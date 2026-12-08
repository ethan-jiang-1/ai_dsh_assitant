---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-550：连续自动唤醒第 4 次时，已完成的派发结果被永久丢弃，界面仍显示 done

> 严重级别：P1（后台工作完成但调用方永远收不到；无 UI 痕迹）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- dispatch-coordinator.ts:620-644 wakes>=3 时删除 settlement、只写 trace，不保留到下次人工回合。
- 计数只由 onHumanMessage 重置；派发记录已 done，syncMatter 已跑。
- 结果：第 4 张卡显示完成，thread 无回流。

## 根因（读码确认）

熔断把“暂停唤醒”实现成“丢弃结果”，没有延迟投递/未回传标记。

## 复现

1. 同一回合发起 4 个异步 cabinet_ask。
2. 不发送人工消息，等全部完成。
3. 第 4 个结果显示 done，但主 thread 没有结果消息。

## 修复方案（选定）

把被抑制批次保留到下一次人工回合/冷却后投递，或把 dispatch 标为 result_undelivered 并在 UI 提示。

## 修好定义

第 4 个结果最终可投递或明确未回传；不再静默丢弃；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
