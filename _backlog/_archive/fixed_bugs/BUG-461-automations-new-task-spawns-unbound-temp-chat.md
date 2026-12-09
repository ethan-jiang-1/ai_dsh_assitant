---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-461：从「规矩 / 记忆」跳入原生「自动化任务」点击 `+ 新建` 会脱离主理人，将用户丢进左栏不可见的孤儿「临时对话」

> 严重级别：P1（导航断裂与孤儿会话泄漏：主理人已有对话记录的日常状态下，用户按幕僚台引导打开「自动化任务」并点击右上角主 CTA `+ 新建`（或下拉「通过对话创建」），壳体直接跳转进左栏完全不可见的「临时对话 · 不写入长期记忆」，脱离主理人与记忆体系）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP 第二轮探索测试与截图实证）｜状态：已修 ｜ 审查：agent — 根因证据、分层回归测试、真实 Chrome 实机复测与截图目检、`pnpm check` 与 `pnpm check:ui` 全绿 ｜ 去向：none

## 现象与现场证据

- 主理人已有 1 轮对话后，从左栏点击「规矩」→「去『自动化任务』」→ 点击右上角主按钮 `+ 新建`：
  - 页面直接跳转至带 `临时对话 · 不写入长期记忆` 标签的空白临时会话（`[data-testid="dsha-hero-unbound"]`），输入框预填「请根据需求创建一个自动化任务。」；
  - 左侧行动看板无此会话条目，用户与该会话建立的上下文完全脱离私人主理人与长期记忆。

## 根因（读码确认）

- `vendor/dsh/packages/client/ui-schedule/src/client/index.ts:225` 与 `TaskManagerPage.tsx:204-213` 将主按钮 `+ 新建` 与下拉首项「通过对话创建」绑定到 `ctx.uiWorkspace.startSession(undefined, { prompt: t('host.createPrompt'), whenDraftExists: 'append' })`。
- `startSession(undefined, ...)` 在主理人非空时会新建一条未绑定任何席位或专事的孤儿临时会话（而下拉第二项「手动创建」与空态「新建自动化任务」走 `createManually()` 页内表单，不产生孤儿会话）。

## 复现

1. 在「私人主理人」发送任意一条消息使其非空。
2. 点击左栏底部「规矩」→ 点击「去『自动化任务』」。
3. 点击右上角主按钮 `+ 新建`（或点击下拉首项「通过对话创建」）。
4. 观察主画面跳入 `临时对话 · 不写入长期记忆` 孤儿会话。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 捕获阶段拦截 `schedules` 面板（`[data-testid="task-manager-page"]`）的 `+ 新建` 主按钮（`[role="group"] > button:first-child`）及对应「选择创建方式」下拉菜单首项（「通过对话创建」）：阻断 `startSession(undefined, ...)`，改为通过 `openPrimaryAssistant(ctx, store)` 切回私人主理人、聚焦输入框并弹出提示 Toast；保留下拉第二项「手动创建」与空态「新建自动化任务」页内表单 100% 原生可用。

## 修好定义

1. 主理人非空时，在「自动化任务」点击 `+ 新建` 或下拉「通过对话创建」，均回到私人主理人会话并聚焦输入框，不产生任何 `dsha-hero-unbound` 临时对话。
2. 下拉「手动创建」与空态「新建自动化任务」仍可正常展开原生手动表单。
3. 单元回归 + 真实 Chrome 实机复测全绿。

## 验收证据

- [`tests/client/action-board-and-native-ux.spec.ts`](../../../tests/client/action-board-and-native-ux.spec.ts) 新增 `BUG-461` 回归测试（含真实 `<li>` 包裹 `[role="menuitem"]` 结构）：验证 `+ 新建` 与下拉首项「通过对话创建」回切主理人，下拉第 2 项「手动创建」完全不受影响（通过）。
- 实机 Chrome CDP 在非空主理人态下复测与截图目检：`+ 新建` 回到主理人（`heroUnbound: false`、`homeActive: true`），下拉「手动创建」正常展开原生手动表单（`manualFormOpen: true`）。
- `pnpm check`（517/517 单测、17/17 门禁零警告）与 `pnpm check:ui` 全绿。
