---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-356：`MarkdownSafe` 强制路径含 `/` 且仅认 `:L<n>`，导致同目录相对链接与 `#L<n>`/`#p<n>` 引用不可点击

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

`MarkdownSafe` 的 `renderInline` 使用 `LOCAL_RE = /^[\p{L}\p{N}_./-]+\.[A-Za-z0-9]{1,8}(?::L\d+(?:-L?\d+)?)?$/u` 并在第 32、36 行强制要求 `href.includes('/')`（`<tag>` 跨代码块裸删问题见 `BUG-306`）。当交付包内互相引用同级文件（如 `[附表](01-summary.md)`、`[研报](report.pdf#p2)` 或 `table.csv:L3`）或使用 `#L<n>` 锚点时，会全部降级为无交互的纯文本。

## 复现线索

1. 源码位置：[markdown-safe.ts](../../../packages/dsh-smart-assistant/src/client/hub/markdown-safe.ts#L21-L39)。

## 修复方案（候选，未选定）

- 放宽 `LOCAL_RE` 与 `includes('/')` 限制，支持当前交付包内同级相对文件及 `#L<n>` / `#p<n>` 引用定位跳转。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
