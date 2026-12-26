---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M9]
---

# BUG-1110：原生归档后立刻撤销时，异步 close 仍提交 archived，matter 与会话状态永久分叉

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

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

- 复核补充（2026-12-27）：`domain/changed` 在 `workspaceRegistry.setState` 把新 state 写回 `this.state` 之前发出，roster-bridge 的 handler 里直接读 `workspaceRegistry.archivedSessionIds` 会拿到旧集合；新快照只在事件 `change.value.archivedSessionIds` 上。native archive 同步因此甚至不会进入 `closeAndArchiveMatter`，修法必须同时消费事件快照并串行化事件。

## 复现
1. 一个活跃 matter 的 session 在原生侧被归档（事件触发 `onWorkspaceArchiveDomainChanged`）；在 `closeAndArchiveMatter` 的 consolidation await 窗口内。
2. 立刻在原生侧取消归档该 session（unarchive）。
3. await 结束：`matters.json` 里该 matter 被写成 `archived`，而 workspace 的 archivedSessionIds 里没有它。
4. 刷新 state：仍 archived（reconcile 跳过 archived 的 matter）→ UI 显示已归档；期望：最终一致（active 或回滚）。

## 修复方案（候选，未选定）
- 方案 A：`onWorkspaceArchiveDomainChanged` 在等待 close 之前不推进 prevArchivedSids，或按每个 matter 记录「正在 close」并提供取消安全检查；close 提交前重新读取最新 archivedSessionIds，若已不是 archived 就撤销该 close。
- 方案 B：close/ re-archive 完成后再 reconcile 一次，并按 archive 事件次序做串行队列（不要 fire-and-forget）。

## 修好定义
- 值域：归档事件后未取消 → 稳定 archived；归档期间 unarchive → close 不提交 archived；`skipWorkspaceArchive:true` 直接调用（无 require 选项）保持旧语义；多次事件 / 快速 archive→unarchive→archive 最终与 workspace `archivedSessionIds` 一致。
- 表示：事件处理按 `workspaceRegistry.archivedSessionIds` 当前快照串行重算 delta；`requireWorkspaceArchived` 只在 native 事件路径启用，普通 close 不改。
- 时序：close 在 consolidation await 前不推进 `prevArchivedSids`；await 期间 unarchive → close 锁内重读 archived 集合后中止提交；后续队列重算不留下 archived matter + unarchived session 分叉；串行队列在 unarchive 后再处理 reopen。
- 相反证据：`tests/host/archive-neighbors.spec.ts` 的 `closeAndArchiveMatter(..., {skipWorkspaceArchive:true})` 直接调用与并发 close 测试保留；`archive-ownership.spec.ts` 的原生 archive/unarchive 测试保留；新增 `archive-unarchive during consolidation leaves the matter active and event sync serialized (BUG-1110)`。
- 升维：把「谁先提交」从 fire-and-forget 竞态改为按事件顺序的单一队列，并在 commit 前重读外部真态；单点检查不够，需事件串行化 + 提交前校验。
- L1重构：`onWorkspaceArchiveDomainChanged` 串行化所有事件（Promise 队列），每轮按当前 archived 快照重算；`closeAndArchiveMatter` 对 native 事件路径在 `matters:all` 锁内重读 `archivedSessionIds`，若已取消归档则中止提交。

## 修复关联
- 改动：`src/host/matter-coordinator.ts` 增加 `archiveSyncTail` 串行队列，`onWorkspaceArchiveDomainChanged(archivedSessionIds?)` 使用事件快照；`closeAndArchiveMatter` 支持 `requireWorkspaceArchived`，在 consolidation 后、`matters:all` 锁内重读 `archivedSessionIds` 并中止过期归档。`src/host/roster-bridge.ts` 从 `change.value.archivedSessionIds` 取快照并传给 matter 与 `healProtectedArchivedSeats`（同一 stale-snapshot 兄弟面一并修复）；`src/host/seat-lifecycle.ts` 的 heal 消费该快照。
- 红：`pnpm exec tsx checks/test/run.ts tests/host/archive-ownership.spec.ts` → 新增 BUG-1110 用例失败（原实现 domain/changed 读旧 state，close 根本未进入 consolidation，测试超时；修复后红转绿）。
- 绿：同命令 → 11 passed，含 `archive-unarchive during consolidation leaves the matter active and event sync serialized (BUG-1110)`（断言 0 次 archived commit、close 返回非 archived、最终 active）、`native archive and unarchive sync a matter even when its session has no live agent (BUG-1110)`、`healing a protected seat archive uses the domain-change snapshot on a real workspace registry (BUG-1110 sibling)`。
- 兄弟面：`archive-neighbors` 直接 `skipWorkspaceArchive` 调用与并发 close 测试保持绿；`roster-bridge` 的 `healProtectedArchivedSeats` 原读旧 state 的同源缺陷已用事件快照修复并加真 registry 回归；全量 host spec 403 passed（复核者复跑）。
