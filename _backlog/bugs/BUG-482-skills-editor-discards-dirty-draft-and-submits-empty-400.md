---
status: 排查中
severity: P1
opened: 2026-12-07
---

# BUG-482：「记忆与成果 → 打法库」编辑器切页签静默丢弃未保存草稿，且空正文提交触发英文 `HTTP 400`

> 严重级别：P1（用户编辑数据静默丢失 + 缺失前端校验：在「打法库」微调用户自定义打法时，编辑后切换页签或点「取消」无任何未保存提醒直接丢弃草稿；清空正文直接点「保存」跳过校验发送 `POST /api/cabinet.growth` 触发 `HTTP 400` 并弹出原始英文 `"slug, description, and body are required."`）｜发现：2026-12-07（第三轮隔离脏态实机 Chrome CDP `probe8-isolated-dirty-audit.mjs` `AUDIT 3`）｜状态：排查中

## 现象与现场证据

- 实机 Chrome CDP（`probe8-isolated-dirty-audit.mjs` `AUDIT 3`）在「记忆与成果 → 打法库」点击 `dsha-memhub-skill-edit-custom-check`：
  1. 清空 `dsha-memhub-skill-body` 为空白并点击 `dsha-memhub-skill-save` → 发出失败请求 `'http 400: http://127.0.0.1:49457/api/cabinet.growth'`；
  2. 填入 `# Unsaved valuable skill edit` 后点击「全部」页签（`dsha-memhub-tab-all`）→ `switchedWithoutWarning: true`，编辑器直接卸载且未保存内容静默丢失。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts)：
  - 第 58–63、331–341 行 `editSkill` 未记录初始 `originalBody`/`originalSeats`，未计算脏状态，也未像原文编辑器（第 109–116 行）在「取消」、切换编辑其他打法或切换 `tab` 时触发放弃确认栏；
  - 第 146–151 行 `saveSkillEdit()` 未在客户端校验 `body.trim() !== ''`，直接透传空正文至宿主 `growth-routes.ts:176` 返回英文 400。

## 复现

1. 进入「记忆与成果 → 打法库」，点击任意非内置打法的「微调」。
2. 清空正文点击「保存」→ 触发 `HTTP 400` 并弹出英文错误。
3. 重新输入一段较长修改，误点顶部「全部」页签或「取消」→ 无确认提示，全部修改瞬间丢失。

## 修复方案（候选，未选定）

- 方案 A（推荐）：在 `editSkill` 状态中记录原始值（`originalBody` / `originalSeats`），在 `saveSkillEdit()` 中前置校验空正文（弹双语友好提示且不发请求），为打法编辑器接入复用 `saveBar` 的未保存放弃二次确认（覆盖「取消」、切编辑另一条打法与切顶栏 `tab`）。
  - 代价：完全复用 `memory-hub-panel.ts` 现有 `saveBar` 模式，零额外样式负担。
- 方案 B：仅在客户端加空正文校验。
  - 代价：误切页签/误点取消仍静默丢失用户心血，违背 6-Blade Checklist #3 脏草稿守卫。
