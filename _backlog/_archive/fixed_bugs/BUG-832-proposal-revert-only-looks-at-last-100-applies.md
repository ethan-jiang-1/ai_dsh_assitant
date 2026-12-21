---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-832：提案 revert 只在最近 100 条 apply 记录里找关联：窗口外退化成文本回退且留下 committed 记录，之后 undo 升级为 needs_attention 幽灵

> 严重级别：P2（大量记忆写入后（>100 条 apply），对旧 proposal 点「撤回」仍 200 且文本被删，但关联 apply 记录仍 committed；之后对该 opId 的 Undo 把记录升级成 needs_attention（409），DREAM 恢复页出现幽灵告警）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r7-*.spec.ts 8/8 绿（修前 8 红） ｜ 去向：none

## 抓法

时序 / 窗口边界：confirm 后连续 101 次 memory-item add，让关联 apply 滑出 listRecentApplies(100)，再 revert → undo。

```
cd runtime/tmp/scratch/round4/routes && pnpm exec tsx probe-proposal-revert-100.ts
```

## 现象与现场证据

```
confirmed status applied
after 101 applies, latest opId op-...
revert status 200 ... proposal status reverted
USER.md contains? false
linked apply record kind ok status committed
undo old op -> 409 {"ok":false,"errorCode":"needs_attention",...}
```

- `host/routes/brain-routes.ts:320`：`facade?.listRecentApplies(100).find(r => r.proposalId === target.id && r.status === 'committed')`。
- `:333-349` 的 fallback 的 revertMemoryBullet 路径只改文本，不 touch apply record。
- `host/memory-write-facade.ts:646-717` 的 undoApplyLocked 对 committed 记录做 inverse patch；不匹配即升 needs_attention。
- 相反证据：`dream-coordinator-and-facade.spec.ts` 的 memory-item/proposal 测试都在 100 条以内。

## 根因（读码确认）

- revert 用截断的 listRecentApplies(100) 当「全部关联记录」的查询；窗口外走文本回退，原 apply 记录保持 committed → proposal 的 reverted 与 apply 的 committed 两个真相不同步。

## 复现

1. pending proposal → confirm，记下 applyRecord.opId。
2. 连续 101 次 `POST /api/cabinet.memory-item {action:'add', targetFile:'shared/MEMORY.md', bullet:'**批量条目N**：…'}`。
3. `POST /api/cabinet.memory-proposal {id, action:'revert'}` → 200，文本已删。
4. `loadMemoryApply(dataDir, opId)` 仍 committed。
5. `POST /api/cabinet.memory-item {action:'undo', opId}` → 409 needs_attention。

## 修复方案（候选，未选定）

- 方案 A：revert 用全量 listMemoryApplies / 按 proposalId 建索引（代价：全量扫，数量有上限可接受）。
- 方案 B：confirm 时把 opId 持久化到 proposal 记录（appliedOpId），revert 直接按 opId 查（代价：schema 字段 + 迁移）。
- 方案 C：fallback 文本回退同时把匹配 apply 记录标 reverted，并让 undoApplyLocked 对 reverted 幂等拒绝（代价：逻辑更全）。

## 修好定义

- **值域**：`tests/host/round4-r7-inbox-memory-routes.spec.ts` → `BUG-832: proposal revert finds its linked apply record beyond the recent-100 window`。confirm 产生的关联 apply 在 101 条无关 memory-item add 之后滑出「最近 100」→ revert 仍按 proposalId 在全量 apply 里找到它；无 facade / 无关联 apply 时的原文本回退路径保留（旧行为，未改）。
- **表示**：不适用——按 `proposalId` 精确匹配，无别名/编码/路径拼写语义。
- **时序**：同一 `it()`：101 条无关 apply 后 revert → 200、proposal `reverted`、USER.md 文本已删、关联 apply record 状态 `committed → reverted`；随后对旧 `opId` 再 undo → 409「cannot transition from status "reverted"」，不再升 `needs_attention`、不产生恢复页幽灵告警。
- **相反证据**：`tests/host/dream-coordinator-and-facade.spec.ts > serves /api/cabinet.dream, /api/cabinet.memory-item (with 409/undo/manual_edit provenance), and /api/cabinet.state metrics`；`tests/host/dream-coordinator-and-facade.spec.ts > BUG-696: resolved_force_reverted restores the beforeSnapshot instead of replaying the patch forward`；`tests/host/cabinet-routes.spec.ts > S3 routes: /api/cabinet.state extensions, memory-proposal confirm/revert/dismiss, seat-direct lazy wake, and live inbox-watcher + relocate + teardown`。

## 修复落地（2026-12-21）

变更：
- `packages/dsh-smart-assistant/src/host/memory-write-facade.ts`：新增 `findCommittedApplyForProposal(proposalId)`（`listMemoryApplies` 全量按 `proposalId` + `status === 'committed'` 查）。
- `packages/dsh-smart-assistant/src/host/routes/brain-routes.ts`：revert 分支由 `facade.listRecentApplies(100).find(...)` 改用 `facade.findCommittedApplyForProposal(target.id)`。

回归：
- `tests/host/round4-r7-inbox-memory-routes.spec.ts > BUG-832: proposal revert finds its linked apply record beyond the recent-100 window`：修前红（`expected 'committed' to be 'reverted'`）→ 修后绿。
- 相邻 suite：同 BUG-827 的 12 文件 93 passed。
