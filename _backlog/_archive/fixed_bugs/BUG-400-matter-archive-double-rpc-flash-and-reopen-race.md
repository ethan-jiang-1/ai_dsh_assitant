---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-400：事项顶栏「✓ 办完归档」触发双重归档闪现空白 Hero/可能滞留，且已归档事项恢复打开缺导航竞态保护

> 严重级别：P1（结案归档过程闪白或二次 RPC 失败时滞留无会话空白页；点击恢复已归档事项后再切页会被迟到回调强行拉回）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- **双重归档闪白/滞留**：在事项顶栏点击 `✓ 办完归档` 时，服务端 `closeAndArchiveMatter` 已经调用 `ctx.workspaceRegistry.archiveSession(...)` 将会话归档；WebSocket 推送立即触发原生 `UiWorkspaceService.clearArchivedCurrent()` 把主画布清空为空白无会话 Hero，而此时前端 `archiveMatterWithToast` 还在等待第二次冗余的 `ctx.uiWorkspace.archiveSession(...)` RPC。若第二次 RPC 因会话已归档或瞬时错误抛错，`.catch()` 会直接跳过 `safeOpenSession(primarySid)`，导致事项在后端已归档但用户被滞留在无会话空白 Hero 页。
- **已归档事项恢复竞态强行拉回**：在左栏展开「已归档」后点击已归档事项 A，若在 `unarchiveSession` + `reopenMatter` 异步完成前用户改点了「私人主理人」或事项 B，待事项 A 的两个 RPC 返回后，代码仍无条件调用 `openSessionAndClose(ctx, A)` 把用户从当前页面强行拉回事项 A。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/host/matter-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) 第 684–688 行：`closeAndArchiveMatter` 默认已执行 `this.ctx.workspaceRegistry.archiveSession(SessionId(latest.sessionId), { stopActivity: true })`。
- [`packages/dsh-smart-assistant/src/client/chrome/cards.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) 第 172–178 行：`archiveMatterWithToast` 在 `store.closeMatter(...)` 成功后，先 `await ctx.uiWorkspace.archiveSession(...)`，之后才执行 `if (returnToPrimary) safeOpenSession(...)`——不仅冗余发两次归档，还让「回主场」依赖第二次归档不抛错。
- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 第 82–85 行：点击已归档事项后直接启动无重入锁、无导航取消令牌的异步 `unarchiveSession → reopenMatter → openSessionAndClose` 链路，未校验期间是否发生了新导航。

## 复现
1. **归档闪白/滞留**：打开任意事项，在网络稍慢（或二次 `archiveSession` 返回失败）条件下点击顶栏 `✓ 办完归档`，主画布先闪现空白无会话 Hero（若二次 RPC 失败则停留于空白页，无法自动回主场）。
2. **恢复拉回**：展开左栏「已归档」，在网络限速下点击已归档事项 A，随后在 200ms 内点击「私人主理人」或活跃事项 B；等待事项 A 的异步请求返回后，页面被强制切回事项 A。

## 修复方案（候选，未选定）
- 方案 A（归档前/后优先切主场并隔离冗余归档 + Action Board 单调导航令牌）：在 `archiveMatterWithToast` 中，当 `returnToPrimary` 为真时先切回主理人会话（或紧接 `closeMatter` 后立即切回，并对兜底 `uiWorkspace.archiveSession` 单独 `.catch(() => {})`）；在 `createActionBoard` 维护递增 `navSeqRef` 与正在恢复的 `matterId` 防重入集合，异步完成前若 `navSeqRef` 已变则中止跳转。代价：改动局部清晰，需同时监听面板/会话变化递增 `navSeqRef`。
- 方案 B（接入 DSH 原生 `ctx.layout.beginNavigation()` AbortSignal）：恢复已归档事项前获取原生导航 `AbortSignal`，任何原生切页或点击其他面板自动中止过期跳转；同时按方案 A 修复双重归档顺序。代价：与原生导航整合更彻底，但需在 `chrome/contracts.ts` 扩展 `layout.beginNavigation` 类型声明。

## 修好定义

- archiveMatterWithToast 先关闭专事再跳转主理人并静默清理会话；action-board 增加 navSeqRef 取消守卫与 reopeningRef 并发去重，消除闪屏滞留与跨页抢焦点。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 2 · Wave 2）
- 关联验证套件：[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
