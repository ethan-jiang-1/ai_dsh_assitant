---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-319：`MemoryHubPanel` 缺同步 `busyRef` 防双击、`Undo` 回调未捕错覆盖中间编辑，且 `Escape` 或切编辑卡静默丢失源码草稿

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P2（「记忆与成果」连续双击确认提案并发撞 409；弹窗撤销改口径或保存文件在卸载/失败时静默丢错或覆盖后续修改；按 `Esc` 不确认就清空源码编辑）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`））｜状态：排查中

## 现象与现场证据

1. [memory-hub-panel.ts](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L36) 仅靠异步 React 状态 `if (busy) return`；第 42 行 `Undo` 无 `.catch()` 且覆写全量 `prev`；第 157 行 `Undo` 在组件卸载后仍引用失活闭包的 `run`。
2. 第 48 与 77 行按 `Escape` 或点另一个文件「编辑原文」时未判定 `sourceDirty` 直接丢掉未保存草稿。

## 根因（读码确认）

- 并发防重入缺少同步 `ref`；全文本撤销未校并发变化；源码编辑器缺少脏状态守卫。

## 复现

1. 在「记忆与成果」源码编辑模式输入新行后按 `Escape` 或直接点另一文件「编辑原文」：修改瞬间无提示丢失。
2. 同一帧双击「确认记住」两次：同时发出两次 POST。

## 修复方案（候选，未选定）

- **方案 A**：加入 `busyRef.current` 同步锁；`Escape` / `startEdit` 在 `sourceDirty` 为真时弹出确认或阻断丢弃；Toast `Undo` 直接调 `store.saveFile`/`store.commitmentsOp` 并捕获报错弹提示。
- **方案 B**：同 A 并限制只有文本仍等于预期已写内容时才允许一键撤销回退，否则改弹提示由人工处理（代价：消除静默覆盖）。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
