---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-523：「流程规则」把规则自己的 [Routine] 定时项列成主理人提醒，原生暂停/删除后规则仍显示已启用但永不触发

> 严重级别：P1（同一规则出现两次；在原生面板改/删日程不会同步 routine.enabled，卡片继续谎报定时触发）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- host state-and-seat.ts:410/422-431 聚合 schedules 时没有过滤 [Routine] 前缀，标题直接用 r.title；routine-coordinator.ts:216 生成 expectedTitle = `[Routine] ${r.title}`。
- client routines-panel.tsx:248-258 把全部 schedules 渲染在「主理人设定的定时提醒」下。
- syncRoutineSchedules 只在 toggle/create/seat 变更时调用；原生 TaskDetail 的暂停/删除没有回调 routine，故不同步。

## 根因（读码确认）

routine 生成的内部日程与主理人提醒共用同一聚合通道，没有来源标记或过滤；原生侧变更没有反向对账。

## 复现

1. 启用「每周行业动态速览」。
2. 看页面底部出现 [Routine] 每周行业动态速览 chip。
3. 在原生自动化任务里暂停它；回到流程规则，卡片仍显示启用/定时触发。

## 修复方案（选定）

聚合时排除 [Routine] 日程（或标注为规则绑定且不可单独编辑）；原生变更后做一次对账，把规则标记为“日程已被外部暂停”。

## 修好定义

主理人提醒区不出现规则内部日程；外部暂停后规则状态可见地失效/可修复；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
