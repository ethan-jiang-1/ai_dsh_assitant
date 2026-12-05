---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-429：「记忆与成果」行内改一条记忆没有保存/取消按钮，切到另一行的「改」会把当前草稿静默丢弃

> 严重级别：P1（主路径丢用户输入：改完一条记忆、顺手点下一行「改」，刚写的内容从 DOM 消失、文件未改、无确认/无 toast/无撤销；同一面板的整文件编辑器却有「未保存修改」确认，行为不一致）｜发现：2026-12-05（CDP 实机，两次独立 scene 复现：tester C 的 c04/c06 + coordinator 的 t38）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本，Chromium 1600×857。

1. 左栏底部「记忆」→「记忆与成果」→「我的画像与偏好」，点任一行右侧「改」：该行出现一个 `textarea`，原「改」按钮变灰；**编辑器内没有任何保存/取消按钮，也没有「Enter 保存 / Esc 取消」提示**。
2. 在 textarea 里输入 `DRAFT5-换行编辑`（不按回车）。
3. 点**下一行**的「改」（`buttons` 里第 2 个「改」，y≈372）：textarea 立刻变成下一行的原文；刚才的 `DRAFT5` 消失。
   - `document.querySelectorAll('textarea')` 仅剩 1 个，值为下一行文本；
   - `GET /api/cabinet.file?key=USER.md` 不含 `DRAFT5`（文件未保存）；
   - 无 `[role=dialog]`、无 toast、无「放弃未保存修改？」确认；`buttons` 中没有 `放弃/取消/保存`。
4. 直接导航回「私人主理人」也一样：编辑器消失、文件未改、无任何提示（`t38` 第二次观测）。
5. 对照：同一面板右上「编辑原文」打开的整文件编辑器有「取消 / 保存修改」按钮，且在切换时能给出未保存确认——行内编辑器两样都没有。

**证据文件**（scratch，不入库）：
- `runtime/tmp/scratch/r2/evidence/t38/02-second-change.png`（切行后草稿消失、无 toast）。
- `runtime/tmp/scratch/r2/evidence/C-manage/c04.log`（第 45–60 行：编辑器 DOM 只有 textarea + disabled「改」；第 148–174 行：草稿消失、`USER.md` 未改、无 dialog/toast）、`04-t4-inline-draft.png`、`05-t5-inline-draft-lost.png`、`06-t6-source-draft-lost.png`。
- `runtime/tmp/scratch/r2/evidence/t35/`：按 Enter 才会出现 `已更新该条记忆 · 撤销`——保存入口只存在于不可见的键盘路径。

## 根因（读码确认）

- 行内编辑由单个 `editingIndex + draft` 状态驱动；点另一行「改」直接替换 `editingIndex`，没有 commit/blur/confirm 守卫；保存只绑在 `onKeyDown`（Enter）上。
- 同一面板的「编辑原文」走另一套整文件编辑状态，带 `取消/保存修改` 与未保存确认；两套编辑器没有共享「脏草稿」保护。
- 位置：[`memory-hub-panel.ts`](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts)（行内编辑器）与 [`chrome/cards.ts`](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) 的整文件编辑器分支。

## 复现

1. 打开「记忆与成果」→「我的画像与偏好」。
2. 点第一行「改」，输入任意文字（不要按 Enter）。
3. 点第二行「改」。
4. 观察：第一行草稿消失、`USER.md` 未变、无确认/无 toast/无撤销。

## 修复方案（候选，未选定）

- 方案 A：行内编辑器加「保存 / 取消」按钮，切换编辑对象前若有脏草稿则弹「放弃未保存修改？」确认（与整文件编辑器一致）。（代价：UI 多两个按钮，最直观；需同步键盘 Enter/Esc 语义。）
- 方案 B：切换行时自动 commit 当前草稿（blur 保存）。（代价：交互更轻，但用户可能误点导致非预期落盘；需要给 toast + 撤销。）
- 方案 C：把行内编辑器与整文件编辑器合并为一套受控编辑状态，统一脏检查与保存入口。（代价：改动面较大，但消除两套行为的漂移。）

## 修复方案（选定）

采用方案 A：

1. 行内编辑器下方增加常驻「保存 / 取消」按钮；未改动时「保存」禁用，改动后启用。
2. 行内编辑状态记录 `original`，切换编辑对象前若有脏草稿则显示「有未保存修改，确认放弃吗？」并提供「继续编辑 / 放弃修改」；只有明确放弃才切换，切行本身绝不落盘。
3. Enter 保存、Esc 取消的键盘语义保留；保存仍走 `saveWithUndo`（含撤销）。
4. 回归测试覆盖「保存按钮落盘」「脏草稿切行需确认」「继续编辑保留草稿」三条。

## 修好定义

1. 打开任一行「改」后，行内编辑器始终渲染「保存 / 取消」两个按钮；未修改时保存禁用，修改后可用。
2. 在行 A 输入草稿后点行 B 的「改」：不会直接替换草稿，而是显示「有未保存修改，确认放弃吗？」与「继续编辑 / 放弃修改」；点「继续编辑」草稿仍在，点「放弃修改」才切到行 B 且 `USER.md` 未被写入。
3. 点「保存」后调用文件保存 API，内容含修改；点「取消」不写盘。
4. 回归测试先红后绿；Enter/Esc 既有行为不回归。

## 验收证据

- `pnpm test:spec -- cabinet-ui-slots`：新增「行内编辑器常驻保存/取消、脏草稿切行弹确认、继续编辑保留草稿、显式保存落盘」回归。
- 保存仍复用 `saveWithUndo`，撤销与 Enter/Esc 语义不变。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
