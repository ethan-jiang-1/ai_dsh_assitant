---
status: 已修
severity: P1
opened: 2026-11-28
---

# BUG-086：右栏溯源阅读器全局监听 `Escape` 劫持焦点——在对话输入框或别处按 `Esc` 误关闭右侧栏

> 严重级别：P1（重要）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check`（75 tests / 17 gates）与无头 Chrome CDP 实测（`readerPresentAfterEsc: true`、`consoleProblems = 0`）｜去向：none（既定交互焦点边界修复）
> 可关闭：是

## 症状

只要右侧栏已打开 `SourceLinkedReader`，无论用户当前焦点在中央对话区输入框 `<textarea>`、左栏菜单还是其他控件，按下 `Escape` 都会直接关闭右栏溯源阅读器标签（实机 CDP 证据：`runtime/tmp/v3-elastic-ux/elastic-report.json` `E1`，聚焦 `<textarea>` 发送 `Escape` 前 `readerPresentBeforeEsc: true`，发送后 `readerPresentAfterEsc: false`）。

## 根因（已确认）

[source-linked-reader.ts](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts) 此前在 `document` 上全局监听 `keydown`，只要 `e.key === 'Escape'` 即无条件触发 `reader.onClose()`，未限制事件来源节点或当前焦点是否位于阅读器自身容器内，也未放行正在输入/交互中的输入框或原生弹出菜单。

## 复现

1. 在「幕僚与档案 → 交付物」打开任意交付包，使右侧栏 `溯源阅读` Tab 处于打开状态。
2. 点击中央会话区输入框 `<textarea>`（聚焦输入状态），或打开左上弹出菜单。
3. 按键盘 `Escape`，可见右侧栏「溯源阅读」标签被直接关闭。

## 修复关联

- [source-linked-reader.ts](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts)（移除全局 `document.addEventListener('keydown')`，改为仅在 `.dsha-reader` 根容器上使用 `tabIndex: -1` + 局部 `onKeyDown` 处理 `Escape`，并忽略 `defaultPrevented` 及可编辑控件）
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 收窄 `Escape` 处理边界（仅在阅读器容器内部按局部 `onKeyDown` 处理，且忽略 `e.defaultPrevented` 与可编辑控件），不再全局劫持主区输入框或原生菜单的 `Escape`。
2. 补齐客户端单测验证：向外部节点或 `<textarea>` 派发 `Escape` 不触发 `onClose()`；仅在阅读器内部按下 `Escape` 才关闭。
3. 实机 CDP 验证：在右侧栏打开阅读器时向外部/文档派发 `Escape`，`readerPresentAfterEsc` 保持为 `true`，`pnpm check` 全绿。

## 验收证据

- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证外部 `<textarea>` 与 `document` 派发 `Escape` 均不触发 `onClose()`，阅读器内部按钮触发 `Escape` 正常调用 `onClose()`；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-086-089-cdp/report.json`）：`1500×960` 与 `760×800` 下 `readerPresentBeforeEsc: true`、`readerPresentAfterEsc: true`，`consoleProblems: []`、`exceptions: []`。
