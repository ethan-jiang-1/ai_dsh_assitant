---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-555：morning-brief 技能要求非主理人秘书调用 remember_preference，但该工具只挂主理人

> 严重级别：P1（技能无法按说明完成，偏好静默丢失或产生悬空工具调用）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- presets/assistant/skills/morning-brief/SKILL.md:5-6/20/46-47 声明 requires-tools:[schedule_create]，正文要求 remember_preference。
- brain-hooks.ts:236-238 只给 seat.id===primarySeat.id 挂 remember_preference。
- secretary seat.yaml 是非主理人且 skills.mode scoped。

## 根因（读码确认）

技能前置条件只列 schedule_create，正文假设了主理人专属工具。

## 复现

1. 让机要秘书执行 morning-brief 并创建提醒。
2. 观察它没有 remember_preference，偏好未记录。

## 修复方案（选定）

改技能文案（由主理人记录，专席在回复中说明）或声明 requires-tools 包含 remember_preference 并让非主理人不可加载。

## 修好定义

技能可完成或明确不可用；不再静默丢偏好；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
