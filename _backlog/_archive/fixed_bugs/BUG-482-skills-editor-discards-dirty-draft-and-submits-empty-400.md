---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-482：「记忆与成果 → 打法库」编辑器切页签静默丢弃未保存草稿，且空正文提交触发英文 `HTTP 400`

> 严重级别：P1（用户编辑数据静默丢失 + 缺失前端校验：在「打法库」微调用户自定义打法时，编辑后切换页签或点「取消」无任何未保存提醒直接丢弃草稿；清空正文直接点「保存」跳过校验发送 `POST /api/cabinet.growth` 触发 `HTTP 400` 并弹出原始英文 `"slug, description, and body are required."`）｜发现：2026-12-07（第三轮隔离脏态实机 Chrome CDP `probe8-isolated-dirty-audit.mjs` `AUDIT 3`）｜状态：已修 ｜ 审查：agent — 机械门禁与实机 CDP 复测全绿 ｜ 去向：none

## 现象与现场证据

- 实机 Chrome CDP（`probe8-isolated-dirty-audit.mjs` `AUDIT 3`）在「记忆与成果 → 打法库」点击 `dsha-memhub-skill-edit-custom-check`：
  1. 清空 `dsha-memhub-skill-body` 为空白并点击 `dsha-memhub-skill-save` → 发出失败请求 `'http 400: http://127.0.0.1:49457/api/cabinet.growth'`；
  2. 填入 `# Unsaved valuable skill edit` 后点击「全部」页签（`dsha-memhub-tab-all`）→ `switchedWithoutWarning: true`，编辑器直接卸载且未保存内容静默丢失。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts)：
  - 第 58–63、331–341 行 `editSkill` 未记录初始 `originalBody`/`originalSeats`，未计算脏状态，也未像原文编辑器（第 109–116 行）在「取消」、切换编辑其他打法或切换 `tab` 时触发放弃确认栏；
  - 第 146–151 行 `saveSkillEdit()` 未在客户端校验 `body.trim() !== ''`，直接透传空正文至宿主 `growth-routes.ts:176` 返回英文 400。

## 复现

1. 进入「记忆与成果 → 打法库」，点击任意非内置打法的「微调」。
2. 清空正文点击「保存」→ 触发 `HTTP 400` 并弹出英文错误。
3. 重新输入一段较长修改，误点顶部「全部」页签或「取消」→ 无确认提示，全部修改瞬间丢失。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 为打法编辑器 `editSkill` 补齐原值脏态追踪、空正文前端拦截及 `saveBarUi` 放弃二次确认，覆盖取消、切换打法与 `switchTab` 切页签全路径。

## 修好定义

1. 空正文点击保存由前端拦截且发出 0 次 `save-skill` 请求。
2. 有未保存修改时点取消/切打法/切页签弹出「继续编辑 / 放弃修改」二次确认，不静默丢草稿。

## 验收证据

- [`tests/client/ux-invariants-contracts.spec.ts`](../../../tests/client/ux-invariants-contracts.spec.ts)：`UX Contract 5` 验证空白正文 `saveSkillCalls === 0` 且切页签保留编辑器并呈现 `dsha-memhub-skill-discard`。
- `pnpm check`（544/544 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
