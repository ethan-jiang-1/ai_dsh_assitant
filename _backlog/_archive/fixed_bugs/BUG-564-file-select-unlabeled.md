---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-564：原始档案文件选择 select 无可访问名称

> 严重级别：P1（a11y：读屏只报组合框和当前文件名，不知道用途）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- cabinet-panel.tsx:880 的 sel(..., tid("dsha-file-select")) 没有 aria-label；sel helper 不支持。
- 同区域 textarea 已有 aria-label。

## 根因（读码确认）

文件选择器依赖选项文本传达语义。

## 复现

1. 进入原始档案编辑。
2. Tab 到文件下拉；读屏只报组合框。

## 修复方案（选定）

给 select 加 aria-label「选择要编辑的原始档案」。

## 修好定义

select 有可访问名称；切换 guard 不变。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
