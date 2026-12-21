---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-811：DREAM 模型输出不是合法 JSON 时仍标 run 完成并推进 `lastDeepRunAt` / `lastSourceFingerprint`，auto 触发不再重试

> 严重级别：P2（一次垃圾输出消耗整轮 DREAM 机会：之后 auto 触发返回 `fingerprint_unchanged`，manual 不带 force 返回 `unchanged_since_last_run`，直到源文件再变或用户 force）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
