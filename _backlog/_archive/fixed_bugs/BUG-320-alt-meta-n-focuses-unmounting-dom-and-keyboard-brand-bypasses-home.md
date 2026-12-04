---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-320：`Alt+Cmd+N` `queueMicrotask` 聚焦在卸载中的旧输入区；桌面非 Mac 键盘 `Tab+Enter` 激活左栏品牌按钮时绕过回家新建幽灵会话

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P2（从「档案与冲突」按 `Alt+Cmd+N` 会聚焦到正被卸载的编辑器；键盘在左栏品牌区按回车会触发外层原生按钮的 `openNewSession`）｜发现：2026-12-04（源码深度审计（`brand-and-home.ts` + 上游 `SidebarRoot.tsx`））｜状态：排查中

## 现象与现场证据

1. [brand-and-home.ts](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts#L95-L98) 先调 `e.preventDefault()` 再查 `openPrimaryAssistant`（即使找不到主席位也吃掉按键），并用单一 `queueMicrotask` 在 React 提交前取 `[contenteditable], textarea`。
2. 上游 [SidebarRoot.tsx](../../../vendor/dsh/packages/client/ui-sidebar/src/client/SidebarRoot.tsx#L295-L307) 将品牌插槽放进原生 `<button onClick={openNewSession}>`，`brand-and-home.ts` 只拦了内部 `<span>` 的点击而未拦截键盘激活。

## 根因（读码确认）

- DOM 聚焦时序早于跨视图切换渲染周期，且品牌锚点交互未覆盖父级按钮键盘事件。

## 复现

1. 在「档案与冲突」有 `<textarea>` 挂载时按 `Alt+Cmd+N`：回主场后底部聊天框并未拿到焦点。
2. 用 `Tab` 移焦点到左栏品牌按钮并按 `Enter`：未回主理人而新开了幽灵会话。

## 修复方案（候选，未选定）

- **方案 A**：仅当能取到 `primary.currentSessionId`（且无弹窗）时再 `preventDefault()`，把聚焦改为两帧或精确匹配 `[data-composer-input]`（避免命中面板内 `textarea`）；在品牌包装节点监听原生父按钮焦点/按键或说明由 `onKeyDown` 处理回车空格归主页。
- **方案 B**：在 `brand-and-home.ts` 用 `setTimeout(..., 0)` + 精确定位主对话框输入元素聚焦（代价：极简 3 行调整）。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
