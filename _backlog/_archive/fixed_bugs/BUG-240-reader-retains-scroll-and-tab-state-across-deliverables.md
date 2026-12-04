---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-240：溯源阅读器切换交付物时保留上一份文档的 `scrollTop` 与窄屏标签页状态

> 状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 在同一个专项对话或同一标签页中打开交付物 A，将右侧「溯源阅读」正文 `.dsha-reader-body` 向下滚动至 `scrollTop = 260`（或在窄侧栏下切到「算术表与原文行号」子标签）。
2. 不关闭右侧边栏，点击打开另一份交付物 B（`openDeliverableInReader` 传入 `preferNewPane: false` 复用同一 tab）：
   - 标题已更新为交付物 B，但 `.dsha-reader-body.scrollTop` 仍停留在 `260`，导致用户直接落在 B 文档半腰；
   - 窄侧栏下组件本地 `useState<'summary' | 'evidence'>('summary')` 也不会切回「核验结论与事实」。

## 复现线索

1. 代码路径：
   - [reader-tab.ts](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts#L58) 调用 `ce(SourceLinkedReader, { reader: buildReaderViewProps(...), wide: sidebar.fullscreen })` 时未传 `key={target.dir}`。
   - [source-linked-reader.ts](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts#L10-L12) 直接复用同一 React 实例的 `pane` 状态与 `.dsha-reader-body` DOM 节点，无 `useEffect` 重置滚动或子标签。
2. 隔离 CDP 探针输出（`explore5.mjs`）：
   - 交付物 A（`Q4 续期与跨境补充说明`）滚动至 `scrollTopBeforeSwitch: 260` 后点击打开交付物 B（`Q4 预算与定价方案`）；
   - `[E5] reader2: {"title2":"Q4 预算与定价方案","scrollTopAfterSwitch":260,...}`。

## 修复方案（候选，未选定）

- 在 `reader-tab.ts` 渲染 `SourceLinkedReader` 时附带 `key={target.dir}`（或在 `SourceLinkedReader` 内部监听 `reader.title` / `dir` 变化重置 `pane` 与 `.dsha-reader-body.scrollTop = 0`）。

## 修好定义

- `reader-tab.ts` 向 `SourceLinkedReader` 传递 `key: target.dir`，并在 `SourceLinkedReader` 内部随 `reader.title` 变化重置 `pane` 为 `'summary'` 与 `.dsha-reader-body.scrollTop = 0`。
- 回归测试证明：在交付物 A 下滑并切到「算术表与原文行号」后切往交付物 B，`scrollTop` 归零且回到「核验结论与事实」。

## 验收证据

- [reader-tab.ts](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts)、[source-linked-reader.ts](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts) 与 [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：传 `key: target.dir` 并在 `reader.title` 变化时重置 `pane` 与 `.dsha-reader-body.scrollTop = 0`。
