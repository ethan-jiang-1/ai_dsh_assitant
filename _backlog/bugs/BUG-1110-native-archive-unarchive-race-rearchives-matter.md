---
status: 排查中
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M9]
---

# BUG-1110：原生归档后立刻撤销时，异步 close 仍提交 archived，matter 与会话状态永久分叉

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：排查中

## 抓法
- 静态审计（2026-12-27）：读 `matter-coordinator.ts:174-192` 的 `onWorkspaceArchiveDomainChanged` 与 `:1035-1075` 的 `closeAndArchiveMatter`（consolidation 在 `matters:all` 之前 await）；以及 `reconcileActiveMatters`（`:643-652`）。

## 最早可拦截层
- 层：host 并发/竞态 spec：让 `consolidateSessionNow` 挂起（或 `withBrainWriteLock` 被占）→ 调 `onWorkspaceArchiveDomainChanged` 触发异步 close → 立刻把该 session 从 archivedSessionIds 去掉并再次调 `onWorkspaceArchiveDomainChanged` → 放行 → 断言最终 matter 状态与会话一致（不应 archived）。

## 现象与现场证据
- `matter-coordinator.ts:176-189`：`onWorkspaceArchiveDomainChanged` 在循环里对「nextArchived 有新 sid」的 matter 发起 `void this.closeAndArchiveMatter(..., {skipWorkspaceArchive:true})`（不 await，即异步），**循环结束立刻** `this.prevArchivedSids = nextArchived`。
- `closeAndArchiveMatter` 的 consolidation 在 `matters:all` 之前 `await`（`:1039-1048`），这期间 matter.status 仍然不是 archived；若用户在这个窗口里从原生侧取消归档（archive 再 unarchive 的第二次事件），`else if (matter.status === 'archived' && this.prevArchivedSids.has(...) && !nextArchived.has(...))` 不成立（status 还没变），**不会触发 reopen**；随后 pending 的 close 还按旧值提交 `archived`。
- 之后 `reconcileActiveMatters` 直接 `if (current.status === 'archived') continue`（`:647`），这个分叉永远不会自愈：matter 是 archived 但 session 是 unarchived。

## 根因（读码确认 / 假设）
`prevArchivedSids` 在异步 close 提交之前先被推进，unarchive 的重开分支因此错过；而 close 的 await 期间 matter.status 还没写 archived（读写的时序空隙）。

## 复现
1. 一个活跃 matter 的 session 在原生侧被归档（事件触发 `onWorkspaceArchiveDomainChanged`）；在 `closeAndArchiveMatter` 的 consolidation await 窗口内。
2. 立刻在原生侧取消归档该 session（unarchive）。
3. await 结束：`matters.json` 里该 matter 被写成 `archived`，而 workspace 的 archivedSessionIds 里没有它。
4. 刷新 state：仍 archived（reconcile 跳过 archived 的 matter）→ UI 显示已归档；期望：最终一致（active 或回滚）。

## 修复方案（候选，未选定）
- 方案 A：`onWorkspaceArchiveDomainChanged` 在等待 close 之前不推进 prevArchivedSids，或按每个 matter 记录「正在 close」并提供取消安全检查；close 提交前重新读取最新 archivedSessionIds，若已不是 archived 就撤销该 close。
- 方案 B：close/ re-archive 完成后再 reconcile 一次，并按 archive 事件次序做串行队列（不要 fire-and-forget）。
