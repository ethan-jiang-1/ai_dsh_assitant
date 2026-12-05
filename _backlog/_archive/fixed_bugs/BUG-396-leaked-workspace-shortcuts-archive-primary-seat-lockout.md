---
status: 已修
severity: P0
opened: 2026-12-05
---

# BUG-396：原生 `ui-workspace` 快捷键泄漏，按 `Alt+⌘A` / `⌘⇧A` 会将主理人或专席归档并导致无法恢复的锁死

> 严重级别：P0（快捷键误归档主理人/专席后 6 秒撤回窗过期即永久锁死，界面无任何取消归档入口；桌面端原生快捷键还会绕过全部 DOM 拦截）｜发现：2026-12-05（读码交叉核对 `vendor/dsh` 确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 在 Web 端聚焦「私人主理人」主场或任意 1v1 专席对话时，按下原生归档快捷键 `Alt+⌘A`（Windows/Linux 为 `Alt+Ctrl+A`；桌面端为 `⌘⇧A` / `Ctrl+Shift+A`），`ui-workspace` 的 `session.archive` 命令仍处于激活状态并直接归档主理人/专席的 `currentSessionId`。
- 屏幕随即被 `UiWorkspaceService.clearArchivedCurrent()` 清空为空白无会话 Hero 页；弹出的 Toast 上「显示已归档」按钮指向已被 Action Board 阴影卸载的 `WorkspaceBrowser`（点击无效）。
- 一旦 6 秒 Undo Toast 消失（或刷新页面），左栏 Action Board 的「已归档」分组仅展示 `state.matters` 而不包含席位会话，且 `openPrimaryAssistant` / `openDirect` 均不会取消归档；用户点击左栏「私人主理人」、品牌标或「我的幕僚 → 回到主场对话」均会被 `clearArchivedCurrent()` 踢回空白页或在宿主 `agent/pre-step` 遭拒，造成主理人永久锁死。
- 同根因下还有多条泄漏快捷键：`Alt+⌘G`（`session.rename`）改名后左栏 Action Board 仍停留在旧 `matter.title`；`⌘⇧F`（`session.fork`）复制出游离会话污染左栏「分话题」；`Alt+⌘O` 触发失效的 `WorkspaceBrowser`；桌面端（`macos`/`windows`）原生 IPC 快捷键（`vendor/dsh/packages/client/shortcuts/src/client/native.ts`）直接派发给 `registry.dispatch`，连 `⌘N` 与 `⌘K` 都会绕过 `brand-and-home.ts` 的 `window.addEventListener('keydown', ..., true)`。

## 根因（读码确认）
- [`vendor/dsh/packages/client/ui-workspace/src/client/shortcuts.ts`](../../../vendor/dsh/packages/client/ui-workspace/src/client/shortcuts.ts) 第 81–117 行持续向 `ctx.shortcuts` 注册 6 条全局命令（`session.new`、`session.search`、`workspace.add`、`session.rename`、`session.fork`、`session.archive`），即使 `sidebar.workspaces` 已被 [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts)（`priority: -10`）阴影替换。
- [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 第 78–94 行仅在 DOM `window` 捕获期拦截了 `KeyK` 与 `KeyN`，完全漏拦 `KeyA` / `KeyF` / `KeyG` / `KeyO`，且无法拦住桌面端原生键盘订阅通路。
- 宿主侧（`seat-lifecycle.ts` / `roster-bridge.ts`）未保护活跃席位会话免遭意外归档，客户端 [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 第 77、112 行与 [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 85 行也未对席位会话提供自愈取消归档能力。

## 复现
1. 启动 `pnpm start` 打开 Web UI，进入「私人主理人」主对话（空闲态）。
2. 按下 `Alt+⌘A`（macOS Web）或 `Alt+Ctrl+A`（Win/Linux Web）。
3. 观察页面立刻跳转至空白无会话 Hero，点击 Toast 中的「显示已归档」无反应。
4. 等待 6 秒 Undo Toast 消失后（或刷新页面），点击左栏「私人主理人」大锚点或「我的幕僚 → 回到主场对话」，主理人无法正常恢复对话，且全界面找不到取消归档入口。

## 修复方案（候选，未选定）
- 方案 A（宿主活跃席位归档自愈保护 + 客户端全量快捷键拦截）：在宿主侧监听 `workspaceRegistry` 归档事件，若被归档会话属于未停用且非轮转中的活跃席位（主理人/专席）则自动拒绝或立即 `unarchiveSession` 自愈，同时在 `openPrimaryAssistant` / `openDirect` 打开前兜底检测并取消归档；在 `brand-and-home.ts` 补齐 `KeyA`（事项转调 `archiveMatterWithToast`，主理人/专席拦截并提示）、`KeyF`、`KeyO`、`KeyG` 拦截。代价：可彻底消灭 Web 与桌面端 P0 锁死，但桌面端 IPC 通道下的 `⌘N`/`⌘K` 仍需结合原生行为兜底。
- 方案 B（在方案 A 基础上增加客户端无主空白会话与快捷键命令级协同）：除宿主席位防归档自愈外，同步处理 `session.rename` 回写 `matter.title` 并拦截 `uiWorkspace` 意外归档/新建产生的孤立状态。代价：跨宿主与客户端改造面略大，但与 DSH 桌面端原生快捷键体系一致性更高（不触碰 `vendor/dsh`）。

## 修好定义

- registerBrandAndHome 捕获拦截泄漏 Alt/Shift/Meta 快捷键防止原生 ui-workspace 归档受保护席位并允许 Alt+Meta+A 归档事项；openDirect 与 runReconcileSeats 对已归档席位自动自愈。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 1 · Wave 1）
- 关联验证套件：[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)、[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
