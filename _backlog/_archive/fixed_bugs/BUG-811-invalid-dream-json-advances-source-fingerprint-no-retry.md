---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-811：DREAM 模型输出不是合法 JSON 时仍标 run 完成并推进 `lastDeepRunAt` / `lastSourceFingerprint`，auto 触发不再重试

> 严重级别：P2（一次垃圾输出消耗整轮 DREAM 机会：之后 auto 触发返回 `fingerprint_unchanged`，manual 不带 force 返回 `unchanged_since_last_run`，直到源文件再变或用户 force）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r5-*.spec.ts + tests/host/round4-r5-*.spec.ts 27/27 绿（修前 25 红） ｜ 去向：none

## 抓法

时序轴：`createMiniDream({llmOutput:'this is not json at all'})` → `requestDream('manual',{force:true})` → 读状态 → 再 idle / manual。

```
pnpm exec tsx runtime/tmp/scratch/round4/growth-dream-memory/probe-invalid-dream.ts
```

## 现象与现场证据

```
after invalid JSON run: state = {"lastDeepRunAt":"...","lastSourceFingerprint":"c32970915366"}
idle retry after invalid JSON: {"skipped":true,"reason":"fingerprint_unchanged"}
manual retry (no force): {"skipped":true,"reason":"unchanged_since_last_run"}
LLM calls total: 1
```

- `host/dream-coordinator.ts:743-763`：`validJson:false, degraded:true` 仍进入 saveDreamStaging / publish；`:945-973` 完成后一律写 `lastDeepRunAt` / `lastSourceFingerprint`。
- `core/dream/policy.ts:186-197` 的 changed 以 lastSourceFingerprint 判定。
- 对照 BUG-765 的修复：`host/brain-hooks.ts:916-918`「only a valid-JSON consolidation advances the watermark」。
- 相反证据：`dream-core.spec.ts` / `dream-coordinator-and-facade.spec.ts` 无 invalid JSON 的状态测试。

## 根因（读码确认）

- `validJson:false` 的 degraded plan 仍走成功收尾，推进了表示「源已成功处理」的 lastSourceFingerprint。

## 复现

1. `createMiniDream({llmOutput:'this is not json at all'})`；`requestDream('manual',{force:true})` 并 await。
2. `loadDreamState(dataDir)` → 有 lastDeepRunAt 与 lastSourceFingerprint。
3. 再 `requestDream('idle')` → fingerprint_unchanged；`requestDream('manual')` → unchanged_since_last_run。

## 修复方案（候选，未选定）

- 方案 A：无效输出不推进 source 水位（可写 lastDeepRunAt 作冷却锚，不更新 lastSourceFingerprint），允许 24h 后再试（代价：需区分已自动清理改变了指纹的 run）。
- 方案 B：`validJson:false` 且无确定性输出时走 finishRunFailed(INVALID_OUTPUT)，不写水位（代价：需配退避/24h 冷却防无限重试）。

## 修好定义

- **值域**：模型输出非法 JSON / 空串 / 非数组 `operations` 时，`lastDeepRunAt` 可写（作冷却锚），但 `lastSourceFingerprint` 不推进；随后 manual（无 force）因 fingerprint 变化仍可重跑，valid JSON 后才推进。回归：`BUG-811 value: invalid DREAM JSON does not advance lastSourceFingerprint and a manual retry without force runs again`。
- **表示**：空串、非 JSON、无 `operations` 字段、非数组 operations 判定一致（都不推进）；合法 JSON `{"operations":[]}` 仍推进（对照）。回归：`BUG-811 representation: empty, non-JSON and operations-less outputs all keep the watermark while valid JSON advances it`。
- **时序**：invalid 后 idle 返回 `auto_cooldown_24h`（不是 `fingerprint_unchanged`）；时间推进后（lastDeepRunAt 老化 ≥7 天）idle 仍可重试；从磁盘 staging resume 的 invalid plan 同样不推进水位（`modelOutputValid` 持久化）。回归：`BUG-811 timing: invalid JSON keeps the cooldown anchor so idle says auto_cooldown_24h and becomes due after the interval`、`BUG-811 timing: a staging resume of an invalid-output plan still does not advance the source watermark`。
- **相反证据**：`tests/core/dream-core.spec.ts` 的 `evaluates 7-day interval, 75% budget pressure, 24h auto cooldown, and manual bypass cleanly` 与 `tests/host/dream-coordinator-and-facade.spec.ts` 的 `recovers across all 8 crash breakpoints, skips LLM on staging resume, and runs 3-branch apply recovery` 保持绿。

## 修复落地（2026-12-21）

- 变更：
  - `packages/dsh-smart-assistant/src/core/dream/schema.ts`：`DreamStagingPlan` 增可选 `modelOutputValid?: boolean` 并在 `isDreamStagingPlan` 校验（缺省=旧 plan，按 valid 兼容）。
  - `packages/dsh-smart-assistant/src/host/dream-coordinator.ts`：staging plan 写入 `modelOutputValid: validated.validJson`；`publishStagingPlan` 仅当 `plan.modelOutputValid !== false` 才写 `lastSourceFingerprint`（`lastDeepRunAt` 照写作冷却锚）。
- 回归：`tests/host/round4-r5-dream-growth-host.spec.ts` 的 `BUG-811 value/representation/timing ×2` 4 条。修前红：4 条全红（invalid JSON 后 state 有 lastSourceFingerprint，idle 返回 fingerprint_unchanged、manual 返回 unchanged_since_last_run）；修后绿（27/27）。
- 相邻 suite：同 BUG-806 全量复跑（core 23/23、host 22/22、routes/brain 81/81、R3 27/27）。
