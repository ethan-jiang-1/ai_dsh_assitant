---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-831：memory-proposal confirm 命中同标题冲突把 DREAM optional 提案标 dismissed 却不写 dream suppression → 下次 DREAM 再提案

> 严重级别：P2（用户确认冲突提案后提案被 dismissed 从活跃列表消失，但 opKey 未抑制；下一轮 DREAM 仍产出同一 opKey 的 optional 提案）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

合同定向 + 路由探针：confirm 命中冲突后读 loadDreamSuppressions；对照 dismiss 分支。

```
cd runtime/tmp/scratch/round4/routes && pnpm exec tsx probe-conflict-suppression.ts
```

## 现象与现场证据

```
confirm -> 200 conflictQueued true proposal status dismissed
suppressions kind ok []
dismiss -> 200
suppressions after dismiss [ 'opkey-dismiss-probe' ]
```

- `host/routes/brain-routes.ts:252-271` 的 confirm 命中冲突：`status:'dismissed'` + conflictQueued，**没有** addDreamSuppression。
- 对照 `:356-358` 的 dismiss 动作有 addDreamSuppression；`host/dream-coordinator.ts:819-832` 的 existingMpOpKeys 只算 pending/applied。
- 相反证据：dismissRunProposals 对 dismissed 提案逐条 addDreamSuppression（既有约定）；无 confirm-冲突分支 suppression 测试。

## 根因（读码确认）

- 冲突分支的 dismissed 与 dismiss 动作的 dismissed 同字不同义（少写 suppression）→ 下一轮 DREAM 的 suppressedKeys 不命中 → 再发布同一 opKey。

## 复现

1. 写一条 `status:'pending', attention:'optional', opKey:'opkey-conflict-probe', dreamRunId:'run-1'` 的 proposal，bullet 与 USER.md 同标题条不同。
2. `POST /api/cabinet.memory-proposal {id, action:'confirm'}` → 200 conflictQueued:true、proposal.status=dismissed。
3. `loadDreamSuppressions(dataDir)` → []（对照 dismiss → 含该 opKey）。
4. 下一轮 DREAM 的 suppressedKeys 无该 key → 再次发布。

## 修复方案（候选，未选定）

- 方案 A：冲突分支补 `if (target.opKey !== undefined) addDreamSuppression(host.dataDir, target.opKey, 'dismissed')`（代价：一行；冲突被接受时是否解除需定义）。
- 方案 B：把「确认→冲突」视为 still-pending 而非 dismissed（代价：状态机/UI 改动，语义更连贯）。
- 方案 C：DREAM 发布前对 conflicts 里 pending 的 proposedClaim 去重（代价：跨文件耦合）。
