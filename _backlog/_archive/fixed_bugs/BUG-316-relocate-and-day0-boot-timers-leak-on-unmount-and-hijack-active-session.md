---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-316：`CabinetMainPanel` 搬家订阅/定时器与 `maybeFocusPrimaryOnDay0` 重试定时器无卸载清理且可能抢回启动期用户已切会话

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P2（触发搬家后卸载面板仍泄漏 `panelInfo` 监听强行弹回面板；冷启动时用户先点进专事会被 450ms 后到重试拉回主场）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`））｜状态：排查中

## 现象与现场证据

1. [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L77-L79) `startRelocate` 建立的 `stopGuard` 与 `setTimeout(stopGuard, 600)` 未挂组件 unmount 清理且可能在卸载后触发 `setNotice`/`selectPanel`。
2. 第 264–268 行 `maybeFocusPrimaryOnDay0` 未检查 `ctx.sidebarRight?.mounted?.getSnapshot()` 是否已挂载其他用户选中的会话。

## 根因（读码确认）

- 异步布局守护未绑定生命周期销毁且首屏焦点探测未判定「已有明确激活会话」。

## 复现

1. 点「切换并搬家」随即按退出或切换至别的工具面板，`keepPanel` 与 `setTimeout` 仍在运行并在条件命中时切回 `cabinet` 面板。
2. Day-0 首次刷新在途时抢先点中某专事，450ms 重试后界面可能被切回主会话。

## 修复方案（候选，未选定）

- **方案 A**：在 `CabinetMainPanel` 用 `useEffect` 清理器托管 `stopGuard` / `timer` 与组件存活引用；`maybeFocusPrimaryOnDay0` 若已有 `mounted?.getSnapshot()` 会话则直接放弃强占（不重连重试）。
- **方案 B**：将搬家期间布局固定收归 store 级事件通知而非临时 DOM 订阅（代价：需扩 `layout` 契约）。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
