---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-481：「记忆与成果」逾期承诺「改口径」渲染裸文本框且无保存/取消按钮，鼠标与移动端用户被锁死

> 严重级别：P1（核心待办操作死锁：在「记忆与成果」逾期承诺点击「改口径」后，卡片内仅出现一个裸 `<textarea>`，既无「保存」「取消」按钮也无键盘快捷键提示，触屏/移动端与依赖鼠标的桌面用户完全无法保存修改或退出编辑态）｜发现：2026-12-07（第三轮隔离脏态实机 Chrome CDP `probe9-airtight-proofs.mjs` `PROOF 1`）｜状态：已修 ｜ 审查：agent — 机械门禁与实机 CDP 复测全绿 ｜ 去向：none

## 现象与现场证据

- 实机 Chrome CDP（`probe9-airtight-proofs.mjs` `PROOF 1`）点击 `dsha-overdue-restate-cmt-dirty-overdue` 后检查 `dsha-overdue-cmt-dirty-overdue` 卡片 DOM：
  - `hasTextarea: true`；
  - `buttonsInsideCard: []`（零个按钮）；
  - `hasSaveBar: false`。
- 对照同一文件 [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 第 197–203 行（记忆行内编辑）：记忆行内编辑在 `NInlineEditor` 下方配套了 `saveBar`（「取消」/「保存」按钮 + `Enter 保存 / Esc 取消` 提示），而第 364–370 行逾期承诺「改口径」遗漏了 `saveBar`。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 第 364–370 行直接返回裸 `NInlineEditor(...)`，未包裹保存/取消操作栏，也未记录原值用于脏态对比。

## 复现

1. 打开含逾期承诺的「记忆与成果」面板。
2. 在「到期待复审」区块点击任意承诺的「改口径」按钮。
3. 观察原按钮行完全消失、仅剩一个无按钮无提示的文本框；点击页面其他处无法保存，移动端/鼠标用户无法确认或取消。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 将逾期承诺 `restating` 行内编辑接入统一 `saveBarUi`，补齐显式「保存」（`dsha-overdue-restate-save`）、「取消」（`dsha-overdue-restate-cancel`）与快捷键提示。

## 修好定义

1. 点击逾期承诺「改口径」后可见显式保存与取消按钮，可鼠标完成保存或退出。
2. 空白输入禁用保存且保留原有 `Enter`/`Esc` 快捷键。

## 验收证据

- [`tests/client/ux-invariants-contracts.spec.ts`](../../../tests/client/ux-invariants-contracts.spec.ts)：`UX Contract 5` 验证点击 `dsha-overdue-restate-*` 后渲染 `dsha-overdue-restate-save` 与 `dsha-overdue-restate-cancel` 且点击取消干净退出。
- `pnpm check`（544/544 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
