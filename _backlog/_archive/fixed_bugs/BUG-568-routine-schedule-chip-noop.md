---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-568：定时提醒 chip 找不到 session 时静默 return，点击完全无反应

> 严重级别：P1（可见提醒点不开；无 toast/回退）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- routines-panel.tsx:42-46 openScheduleDetail：sid 为空直接 return。
- 按钮仍可点，无 disabled/提示。

## 根因（读码确认）

找不到会话被当成无声 no-op。

## 复现

1. 让提醒关联的会话被清理/缺失。
2. 点该提醒 chip。
3. 无反应。

## 修复方案（选定）

sid 为空时 toast + 回退自动化任务页，或禁用并说明。

## 修好定义

点击有反馈/回退；有 sid 路径不变。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
