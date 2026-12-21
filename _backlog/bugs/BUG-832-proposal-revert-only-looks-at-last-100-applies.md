---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-832：提案 revert 只在最近 100 条 apply 记录里找关联：窗口外退化成文本回退且留下 committed 记录，之后 undo 升级为 needs_attention 幽灵

> 严重级别：P2（大量记忆写入后（>100 条 apply），对旧 proposal 点「撤回」仍 200 且文本被删，但关联 apply 记录仍 committed；之后对该 opId 的 Undo 把记录升级成 needs_attention（409），DREAM 恢复页出现幽灵告警）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
