---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-228：`archiveMatterWithToast` 未传 `stopActivity: true` 且吞异常，专项尚有活跃轮次/子代理时归档导致前后端状态脱节

> 严重级别：P1（当专项仍有运行中轮次或子代理时点「✓ 办完归档」，后端已写为 `archived` 并弹出绿色成功 Toast，而 DSH 原生会话因未传 `stopActivity: true` 拒绝对话归档并被静默吞错，导致状态割裂）｜发现：2026-12-04（源码审计 + 上游 `vendor/dsh` 契约核对）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 核对 [`packages/dsh-smart-assistant/src/client/chrome/cards.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L149-L163) 的共享助手 `archiveMatterWithToast`：
   ```ts
   await store.closeMatter(matter.matterId)
   if (typeof ctx.uiWorkspace?.archiveSession === 'function') await ctx.uiWorkspace.archiveSession(matter.sessionId).catch(() => {})
   showCabinetToast(tr(`已办完归档「${matter.title}」`, `Archived "${matter.title}"`, lang), { tone: 'success' })
   ```
2. 核对上游 [`vendor/dsh/packages/api/workspace-controller/src/client/service.ts`](../../../vendor/dsh/packages/api/workspace-controller/src/client/service.ts#L83-L87) 与 [`README.md`](../../../vendor/dsh/packages/api/workspace-controller/README.md#L25)：
   - `archiveSession(sessionId)` 在不传 `{ stopActivity: true }` 时，只要目标会话存在任何运行中 `turn`、`subagent`、`job` 或 `schedule`，Host 会直接拒绝并抛出 `WorkspaceArchiveError`（`workspace/session-active`）；
   - `archiveMatterWithToast` 用 `.catch(() => {})` 把该拒绝彻底吞掉，紧接着弹出绿色「已办完归档」Toast；结果是 `matters.json` 已标记 `archived` 且服务端派单被中断，而 `workspaceRegistry.archivedSessionIds`（以及客户端正在跑的轮次/子代理）可能未能同步归档，重启或在其他原生长窗中仍处于未归档状态。

## 根因（读码确认）

- `archiveMatterWithToast` 调用 `ctx.uiWorkspace.archiveSession(matter.sessionId)` 时遗漏 `{ stopActivity: true }` 选项，同时用空 `.catch(() => {})` 吞掉了 `WorkspaceArchiveError`。
- 另一方面，宿主 `closeAndArchiveMatter` 在 [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2133) 也未传 `{ stopActivity: true }`（且 `consolidateSessionNow` 在先、`interruptOpenDispatchesForMatter` 在后）。

## 复现

1. 启动一个正在执行后台派单或子代理激活（或正在流式回复）的专项。
2. 在该专项仍处于运行态时点击顶栏「✓ 办完归档」。
3. `matters.json` 被写入 `archived` 并弹出成功 Toast，但 `uiWorkspace.archiveSession` 因 `workspace/session-active` 拒绝并被吞错，原会话未被 DSH 工作区控制器真正归档。

## 修复方案（候选，未选定）

- **方案 A**：在 `archiveMatterWithToast` 调用 `ctx.uiWorkspace.archiveSession(matter.sessionId, { stopActivity: true })`（或先弹窗确认正在运行的任务会被终止），且在 `roster-bridge.ts` 的 `closeAndArchiveMatter` 同样传入 `{ stopActivity: true }`（代价：归档即强制停掉该专项内运行中的轮次与子代理，与「办完归档自动停子代理」产品契约一致）。
- **方案 B**：仅在客户端捕获 `workspace/session-active` 时提示用户确认「仍有幕僚/对话进行中，确认停止并归档？」，确认后再传 `{ stopActivity: true }`（代价：多一次弹窗，但防止误点丢失未完成流式输出）。

## 修好定义

- `closeAndArchiveMatter` 与 `archiveMatterWithToast`（含 `createCloseMatterMenuItem`）均向原生 `archiveSession` 传入 `{ stopActivity: true }`，且 `archiveMatterWithToast` 不再使用 `.catch(() => {})` 吞掉拒绝异常。
- 回归测试证明：带运行中任务的专项归档时向 `archiveSession` 传入 `{ stopActivity: true }`，异常时显式报错不弹假成功 Toast。

## 验收证据

- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts)、[cards.ts](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) 与 [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：双方归档均传 `{ stopActivity: true }` 并显式传播失败 Toast。
