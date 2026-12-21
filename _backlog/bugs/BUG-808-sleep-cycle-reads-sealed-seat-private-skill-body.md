---
status: 排查中
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-808：`runSleepCycle` 仍把 `listCabinetSkills()` 的全席位（含 cabinet-sealed）私有技能喂给 sleep 分析：sealed 技能正文进入共享 growth-proposals

> 严重级别：P1（BUG-681 只修了 DREAM 的 gatherReadOnlyInputs 过滤；同一份未过滤 listCabinetSkills 仍被 runSleepCycle 使用，cabinet-sealed 席位私有 SKILL.md 的 body 被复制进全局 growth 提案并随 `/api/cabinet.state` 下发）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
