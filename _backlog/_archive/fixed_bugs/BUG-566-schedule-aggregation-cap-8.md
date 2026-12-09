---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-566：每个席位的日程聚合静默截断到 8 条，无 +N 或提示

> 严重级别：P1（第 9 条提醒在幕僚台永久不可见）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- state-and-seat.ts:424 `if (bucket.length >= 8) continue`；没有计数/overflow 字段。
- UI 直接渲染 schedulesBySeat，无“更多”提示。

## 根因（读码确认）

聚合层用硬上限丢数据，没有把 overflow 交给 UI。

## 复现

1. 给同一席位创建 9 条活跃日程。
2. 打开幕僚/流程规则。
3. 只看到 8 条，无提示。

## 修复方案（选定）

返回 total + 前 8 条，UI 显示“还有 N 条”；或去掉上限。

## 修好定义

第 9 条可见或明确 +N；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
