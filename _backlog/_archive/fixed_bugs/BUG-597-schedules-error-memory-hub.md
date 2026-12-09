---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-597：schedulesError 只接到流程规则页，记忆与成果/伴随视图仍把失败日程显示成“暂无提醒”（BUG-569 残留）

> 严重级别：P1（日程读取失败时，承诺与提醒页仍显示可信的空态；用户以为提醒没了）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- state-and-seat.ts:437/477 设置并发布 schedulesError。
- routines-panel.tsx:138-141 已消费；memory-hub-panel.tsx:921-925 空态未判断；session-views.tsx:284-286 不渲染。
- api.ts:76 已有类型。

## 根因（读码确认）

同一错误标志只接了一个消费者。

## 复现

1. 让 schedule.list 失败。
2. 打开记忆与成果 → 承诺待办。
3. 显示“暂无待跟踪的承诺事项”，无错误/重试。

## 修复方案（选定）

memory hub 与 session-views 都按 schedulesError 渲染错误 + 重试；补两处行为测试。

## 修好定义

- 卡面修复落地；失败/负载路径可观察、可恢复，不静默假绿。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负载负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
