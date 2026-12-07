---
status: 排查中
severity: P1
opened: 2026-12-07
---

# BUG-481：「记忆与成果」逾期承诺「改口径」渲染裸文本框且无保存/取消按钮，鼠标与移动端用户被锁死

> 严重级别：P1（核心待办操作死锁：在「记忆与成果」逾期承诺点击「改口径」后，卡片内仅出现一个裸 `<textarea>`，既无「保存」「取消」按钮也无键盘快捷键提示，触屏/移动端与依赖鼠标的桌面用户完全无法保存修改或退出编辑态）｜发现：2026-12-07（第三轮隔离脏态实机 Chrome CDP `probe9-airtight-proofs.mjs` `PROOF 1`）｜状态：排查中

## 现象与现场证据

- 实机 Chrome CDP（`probe9-airtight-proofs.mjs` `PROOF 1`）点击 `dsha-overdue-restate-cmt-dirty-overdue` 后检查 `dsha-overdue-cmt-dirty-overdue` 卡片 DOM：
  - `hasTextarea: true`；
  - `buttonsInsideCard: []`（零个按钮）；
  - `hasSaveBar: false`。
- 对照同一文件 [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 第 197–203 行（记忆行内编辑）：记忆行内编辑在 `NInlineEditor` 下方配套了 `saveBar`（「取消」/「保存」按钮 + `Enter 保存 / Esc 取消` 提示），而第 364–370 行逾期承诺「改口径」遗漏了 `saveBar`。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 第 364–370 行直接返回裸 `NInlineEditor(...)`，未包裹保存/取消操作栏，也未记录原值用于脏态对比。

## 复现

1. 打开含逾期承诺的「记忆与成果」面板。
2. 在「到期待复审」区块点击任意承诺的「改口径」按钮。
3. 观察原按钮行完全消失、仅剩一个无按钮无提示的文本框；点击页面其他处无法保存，移动端/鼠标用户无法确认或取消。

## 修复方案（候选，未选定）

- 方案 A（推荐）：在 [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 将逾期承诺 `restating` 的 `NInlineEditor` 包入与记忆行内编辑一致的纵向容器 + `saveBar`（含「取消」「保存」按钮、`Enter 保存 / Esc 取消` 提示、空值/未改禁用态与 `data-testid="dsha-overdue-restate-save"`/`-cancel`），并抽提共用保存提交函数。
  - 代价：复用已有 `saveBar` 辅助函数，零新 CSS 依赖。
- 方案 B：仅增加文字提示 `按 Enter 保存`。
  - 代价：移动端软键盘与鼠标用户依然无显式「保存」「取消」按钮，交互体验残缺。
