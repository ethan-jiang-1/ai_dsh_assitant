---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-251：「记忆与成果」行内编辑清空内容直接提交会无确认静默删除整条记忆且提示「已更新」

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 在「记忆与成果」面板点击某条记忆下的「改」（触发 `NInlineEditor`），清空输入框内容为空并按回车确认保存。
2. 前端未校验非空，直接调用 `updateMemoryLine(raw, lineIndex, '')` 将整行从 `USER.md` / `shared/MEMORY.md` 中 `splice` 删除，同时弹出绿色提示「已更新该条记忆 · 撤销」（而非删除确认或提示不能为空）。

## 复现线索

1. 源码位置：
   - [memory-hub-panel.ts](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L51) `saveInlineLine` 未判断 `inlineEdit.value.trim() === ''`；
   - [cards.ts](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L181-L183) `updateMemoryLine` 在 `clean === ''` 时直接执行 `lines.splice(lineIndex, 1)`。
2. 隔离 CDP 探针实测输出（`explore_r2.mjs` 对 `USER.md` 行内编辑清空回车）：
   - `[R2] memoryInlineEmptyDelete: {"beforeLines":4,"afterLines":3,"deleted":true}`

## 修复方案（候选，未选定）

- 行内编辑提交空白文本时提示「内容不能为空，若需删除请点别记或使用源码编辑器」并拒绝静默删行（或在确需删除时给出明确删除文案/确认）。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
