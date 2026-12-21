---
status: 已修
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-808：`runSleepCycle` 仍把 `listCabinetSkills()` 的全席位（含 cabinet-sealed）私有技能喂给 sleep 分析：sealed 技能正文进入共享 growth-proposals

> 严重级别：P1（BUG-681 只修了 DREAM 的 gatherReadOnlyInputs 过滤；同一份未过滤 listCabinetSkills 仍被 runSleepCycle 使用，cabinet-sealed 席位私有 SKILL.md 的 body 被复制进全局 growth 提案并随 `/api/cabinet.state` 下发）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r5-*.spec.ts + tests/host/round4-r5-*.spec.ts 27/27 绿（修前 25 红） ｜ 去向：none

## 抓法

读码 + 真实 host 探针：在 cabinet-sealed 席写私有 SKILL.md，`recordGrowthNegativeFeedback` 两次，`runSleepCycle()` 后读 growth proposals。

```
pnpm exec tsx runtime/tmp/scratch/round4/growth-dream-memory/probe-sealed-sleep.ts
```

## 现象与现场证据

```
seats: chief:cabinet-general:confidential, research:cabinet-external:internal, finance:cabinet-sealed:confidential
listCabinetSkills includes sealed skill: true
runSleepCycle generated: 1
{"origin":"sleep-patch","kind":"skill","targetScope":"finance","title":"sealed-secret-playbook · 避坑补丁","skillSlug":"sealed-secret-playbook","bodyHasSecret":true,...}
generated JSON contains sealed secret? true
```

- `host/growth-coordinator.ts:311`：`existingSkills: this.listCabinetSkills()` 未过滤；`:981-1022` 的 listCabinetSkills 扫全量 `advisors/<seat>/skills` 并返回 body；`:319` 把 generated 存入 shared growth proposals。
- `core/growth/sleep.ts:201-229` 的 `analyzeAntiPatternPatches` 用 `sk.body` 生成 skillBody。
- 对照已修：`host/dream-coordinator.ts:1082-1088`（BUG-681 的 DREAM 过滤）。
- 相反证据：BUG-681 的回归只测 DREAM 路径；`v6-slice2-growth-coordinator.spec.ts` 的 BUG-644 host 测试没断言 sleep-patch 不读 sealed skill body。

## 根因（读码确认）

- 只修了 DREAM 一侧的过滤，`CabinetGrowthCoordinator.runSleepCycle` 仍用全量 `listCabinetSkills()`；触发点是 matter close / compaction 事件，无需 DREAM。

## 复现

1. manifest 含 cabinet-sealed 席位 finance；在 `advisors/finance/skills/sealed-secret-playbook/SKILL.md` 写合法 frontmatter + 机密 body。
2. `recordGrowthNegativeFeedback(dataDir, 'skills', 'sealed-secret-playbook', 'x')` 两次。
3. `new CabinetGrowthCoordinator(ctx, host).runSleepCycle()` → `sleep-patch` 提案 skillBody 含 sealed 原文。

## 修复方案（候选，未选定）

- 方案 A：把 DREAM 的 skills 过滤抽成共享 helper，runSleepCycle 传过滤后的列表（代价：与 DREAM 同口径）。
- 方案 B：core 分析器按席位/档位拒绝 sealed（代价：需扩展 core API）。

## 修好定义

- **值域**：`cabinet-sealed` 席位私有 `advisors/<seat>/skills/**/SKILL.md` 的 `body` 不得进入 sleep 合成输入（`existingSkills`），含 `tiers: [cabinet-sealed]` 的席位私有技能与失效/未知 owner 的席位技能同样排除；bundled/shared 与非 sealed 席位私有技能保持原行为。回归：`BUG-808 value: runSleepCycle never feeds a cabinet-sealed private skill body into shared growth proposals`。
- **表示**：`listCabinetSkills()` 管理面板全量列表仍返回 sealed 技能（不改面板契约），只有 sleep 输入经过滤；同一 `negativeCount >= 2` 的 shared 技能仍产出 `sleep-patch`，sealed 双胞胎不产出。回归：`BUG-808 representation: a shared skill still yields a sleep patch while the sealed twin is excluded`。
- **时序**：重复 `runSleepCycle` 仍排除 sealed 技能；技能移入 `skills/` 共享根后恢复可合成。回归：`BUG-808 timing: repeated sleep cycles keep the sealed skill excluded while a newly shared skill becomes eligible`。
- **相反证据**：`tests/host/dream-coordinator-and-facade.spec.ts` 的 `BUG-681: DREAM input excludes cabinet-sealed private SKILL.md bodies from its skills set`、`tests/core/v6-slice3-sleep-and-hub.spec.ts` 的 `queues anti-pattern failure-mode patches only when negativeCount >= 2 on non-bundled skills`、`tests/host/v6-slice2-growth-coordinator.spec.ts` 的 `BUG-644 (host): excludes cabinet-sealed/confidential MEMORY.md from runSleepCycle and filters non-user injected session messages` 保持绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/host/growth-coordinator.ts` 新增私有 `sleepInputSkills()`：在 `runSleepCycle` 把 `listCabinetSkills()` 的全量列表换成过滤后列表（seat-scope 且 owner 席位为 `cabinet-sealed` / `tiers` 含 `cabinet-sealed` / owner 缺失或 disabled 的技能剔除）；`listCabinetSkills()` 面板行为与 `exportDesensitizedSkills` 不变。
- 回归：`tests/host/round4-r5-dream-growth-host.spec.ts` 的 `BUG-808 value/representation/timing` 3 条。修前红：3 条全红（`runSleepCycle` 生成 1 条含 `SEALED_PRIVATE_PLAYBOOK_BODY_9931` 的 `sleep-patch`）；修后绿（27/27）。
- 相邻 suite：同 BUG-806 全量复跑（core 23/23、host 22/22、routes/brain 81/81、R3 27/27）。
