---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-585：conflicts.json / memory-proposals.json 损坏时被当作“没有待裁决”，安全队列静默消失

> 严重级别：P1（静默空成功：未可信冲突/提案还在磁盘但 UI 显示 0）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- state-and-seat.ts:324-325 loadConflicts 非 ok 时 []。
- routes/shared.ts:136-140/142-156 selectMemoryProposal* 非 ok 返回 []。
- 状态无 error 字段；同一类已在 schedulesError 修过（569）。

## 根因（读码确认）

读取器把“损坏”折叠成“空”，状态层没有错误通道。

## 复现

1. 截断 shared/conflicts.json。
2. 打开档案与冲突/ambient dock。
3. 显示 0 冲突/0 提案，无错误；接受路由 500/404。

## 修复方案（选定）

返回 conflictsError/memoryProposalsError 标志并可重试；或整 state 500；补负控。

## 修好定义

- 卡面修复方案落地；失败路径有正确状态/错误/回滚，不静默成功。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小宿主/路由负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
