---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-569：日程服务读取失败时 state 聚合返回空日程，UI 显示“没有提醒”

> 严重级别：P1（错误被当成空列表；提醒消失且无重试）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- state-and-seat.ts:432-436 catch 只写日志并把 schedulesBySeat 清空。
- 客户端没有 state.error/日程重试。

## 根因（读码确认）

聚合 catch 用空数组吞错，没有把失败传给 UI。

## 复现

1. 让 schedule.list 失败。
2. 打开流程规则/幕僚。
3. 提醒区为空，无错误。

## 修复方案（选定）

在 state 中标 schedulesError/loading，UI 显示错误+重试；不要用空数组冒充无提醒。

## 修好定义

失败有错误/重试；成功空态仍正确；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
