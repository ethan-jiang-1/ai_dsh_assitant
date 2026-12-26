---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M9]
---

# BUG-1104：恢复已归档事项时吞掉 unarchiveSession 失败，下一次 state 又把它自动归档

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

## 抓法
- 静态审计（2026-12-27）：读 `matter-coordinator.ts:1082-1113` 的 `reopenMatterLocked` 与 `:640-652` 的 `reconcileActiveMatters`；`state-and-seat.ts:346` 每次 state GET 都会 reconcile。

## 最早可拦截层
- 层：host 协调器失败矩阵：把 `ctx.workspaceRegistry.unarchiveSession` 设成 reject，`reopenMatter` 仍返回成功；随后 `handleGetState` 后断言状态；真实期望是 reopen 要如实报错或把 archived 状态同步修好。

## 现象与现场证据
- `matter-coordinator.ts:1086-1091`：`unarchiveSession` 的 rejection 被 `.catch(err => this.log.warn(...))` 吞掉，继续往下提交 `status: turned`。
- 下一次任意 `/api/cabinet.state` 先 `reconcileActiveMatters()`（`state-and-seat.ts:346`）：它看到 workspace 的 `archivedSessionIds` 里仍有该 session，且 matter 非 archived → **立即再次自动归档**（`matter-coordinator.ts:642-652`）。
- 后果：UI 上「已恢复办理」toast 刚出，刷新就掉回已归档；用户反复重试无效。

## 根因（读码确认 / 假设）
`reopenMatterLocked` 对 `unarchiveSession` 的失败只 warn 不阻断，仍提交 `turned`；下一次 state GET 的 `reconcileActiveMatters` 看到 session 仍在 archivedSessionIds 就再次把 matter 归档。

## 复现
1. 在隔离 home 把 `workspaceRegistry.unarchiveSession` 打桩为 reject（或模拟其失败）。
2. 点已归档事项「恢复办理」（POST `/api/cabinet.matter` reopen）→ 200 /「已恢复办理」。
3. 现在任意一次 state GET / 刷新：该 matter 又变 `archived`；记录显示 `archivedFromStatus`。
4. 期望：reopen 失败要报错（别谎称成功），或先成功 unarchive 才能提交非 archived 状态。

## 修复方案（候选，未选定）
- 方案 A：unarchiveSession 失败时**不提交** matter 状态，回滚/报 409；让 UI 的错误路径与重试出现。
- 方案 B：reconcile 时把这种「matter 非 archived、session 仍 archived」的不一致判为 needs-attention 而不是静默改状态并 toast。
- 需同时裁决：是否可能合法出现这种不一致（例如用户手动从原生侧归档）。

## 修好定义
- 值域：未归档 matter → reopen 幂等返回原记录（不调 unarchive）；已归档且 unarchive 成功 → 提交非 archived；unarchive reject → reopen 抛错、matter 仍 archived、下一次 state GET 不谎称已恢复；`skipWorkspaceUnarchive:true`（原生事件路径）保持原语义。
- 表示：unarchive 失败以 rejection 作为唯一失败信号，不 catch 成 warn；返回状态与磁盘一致。
- 时序：归档 → 原生 unarchive 失败 → reopen 失败且 archived → 恢复 unarchive 能力后重试成功；失败期间 `reconcileActiveMatters` 保持 archived。
- 相反证据：`tests/host/archive-ownership.spec.ts` 既有原生 archive/unarchive 测试与 `cabinet-real-controller-seams` reopen 测试保留；新增 `reopen failure keeps the matter archived and retry succeeds after unarchive is restored (BUG-1104)`。
- 升维：生命周期提交必须在外部副作用成功后发生；不把失败吞成成功 toast，也不靠 reconcile 事后再修分叉。
- L1重构：`reopenMatterLocked` 对 `unarchiveSession` 直接 await（不再 `.catch`），失败时由异常阻止 `commitMatter`，状态机只在成功副作用后推进。

## 修复关联
- 改动：`src/host/matter-coordinator.ts` 的 `reopenMatterLocked` 直接 `await workspaceRegistry.unarchiveSession`，失败向上抛且不提交 matter 状态；`skipWorkspaceUnarchive` 原生事件路径保持原语义。
- 红：`pnpm exec tsx checks/test/run.ts tests/host/archive-ownership.spec.ts` → 新增 BUG-1104 用例失败（reopen 成功 resolved 而非拒绝）。
- 绿：同命令 → 11 passed，含 `reopen failure keeps the matter archived and retry succeeds after unarchive is restored (BUG-1104)`（失败后 reconcile 仍 archived，恢复 unarchive 后重试成功）。
- 兄弟面：既有原生 archive/unarchive 与 reopen 测试保持绿；client 先 unarchive 再调 host reopen 的路径对非 archived id 幂等。
