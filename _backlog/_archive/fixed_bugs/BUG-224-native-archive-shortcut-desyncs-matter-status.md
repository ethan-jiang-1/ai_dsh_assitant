---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-224：通过原生快捷键 `Alt+Cmd+A` 归档专项会话后，`matters.json` 仍停留在活跃态导致双面割裂

> 严重级别：P1（左栏显示「已归档」，但 `matters.json` 与主页「进展与成果」总看板仍认为该专项活跃，后台派单也不中断）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore2.mjs`）：
   - 打开活跃专项 `mtr-b7469eff-f`（状态 `turned`），按下原生 `session.archive` 快捷键 `Alt+Meta+A`；
   - 左栏行动看板立即将该专项移入「已归档（2）」（`boardTxt: "...已归档"`）；
   - 查询 `GET /api/cabinet.state`：`matterStatusOnDisk` 仍为 `"turned"`（未变为 `"archived"`）。
2. 由于 `matters.json` 的 `status` 未同步归档：
   - 主页「进展与成果」页签的 `activeMatters`（`status !== 'archived'`）仍把该专项当成活跃专项渲染在「手头的事」看板中；
   - 后台 [`reconcileActiveMatters`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L801) 仅跳过 `current.status === 'archived'`，因此继续轮询重算它；
   - 若该专项仍有运行中派单，`interruptOpenDispatchesForMatter` 完全不会被调用。

## 根因（读码确认）

- [`vendor/dsh/packages/client/ui-workspace/src/client/shortcuts.ts`](../../../vendor/dsh/packages/client/ui-workspace/src/client/shortcuts.ts#L111-L116) 注册的 `session.archive`（Web `Alt+Cmd+A` / Desktop `Shift+Cmd+A`）直接调用宿主 `workspaceRegistry.archiveSession(target.id)`，不经过本包 [`archiveMatterWithToast`](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L149-L163) 或 `/api/cabinet.matter { action: 'close-and-archive' }`；
- [`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 未监听原生 `workspaceRegistry` 的会话归档/解档事件，仅在客户端 [`action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts#L50) 单向把 `nativeArchived` 映入 `'archived'` 分桶。

## 复现

1. 打开任意活跃专项会话（如状态为 `active`、`pending_confirm` 或 `turned`）。
2. 按下 `Alt+Cmd+A`（macOS Web）触发原生会话归档。
3. 回到主页打开「进展与成果」页签并查询 `/api/cabinet.state`：左栏已归入「已归档」，但总看板与 `matters.json` 中该专项仍处于非归档活跃状态。

## 修复方案（候选，未选定）

- **方案 A（宿主监听 `workspaceRegistry` 归档/解档联动）**：在 `roster-bridge.ts` 订阅 `workspaceRegistry` 变更（或 `session/archived`），当发现某个非归档 `MatterRecord` 的 `sessionId` 出现在 `archivedSessionIds` 时自动补齐 `closeAndArchiveMatter`（含中断开放派单），反之亦然（代价：需核对 `workspaceRegistry` 变更事件与 `rotateSeat` 内部归档旧会话的时序，避免重入循环）。
- **方案 B（客户端捕获 `session.archive` 快捷键引导到 `archiveMatterWithToast`）**：类似 BUG-212 在 `window` capture 拦截 `session.archive` 快捷键，若当前为专项则改走 `archiveMatterWithToast`（代价：仅覆盖快捷键，不覆盖原生其他归档入口，且需多端快捷键矩阵）。

## 修好定义

- `CabinetRosterService` 订阅 `domain/changed`（`workspace`）并在 `reconcileActiveMatters` 核对 `workspaceRegistry.archivedSessionIds`，原生归档专项会话时自动同步结案归档 `matters.json` 并中断开放派单；原生解档过渡时同步恢复。
- 回归测试证明：`workspaceRegistry.archiveSession` 归档专项会话后，`matters.json` 同步变为 `archived` 且运行中派单被标为 `interrupted`。

## 验收证据

- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 与 [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)：监听 `domain/changed`（`workspace`）并结合 `reconcileActiveMatters` 校验 `archivedSessionIds` 实现原生归档/解档与 `matters.json` 双向同步及中断派单。
