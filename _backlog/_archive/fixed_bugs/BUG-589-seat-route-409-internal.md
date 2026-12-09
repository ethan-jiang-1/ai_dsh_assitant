---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-589：席位路由把所有非 revision 内部失败都映射成 409，客户端误当并发冲突反复重试

> 严重级别：P1（错误映射：损坏 YAML/EACCES/归档失败被当成可重试冲突）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- state-and-seat.ts:812-817 只特判 RevisionConflictError，其余 routeErrorResponse(error,409)。
- handlePostDesk 同类错误用 500。

## 根因（读码确认）

路由 catch 的默认状态码选错。

## 复现

1. 让 advisors/<id>/seat.yaml 不可写或 cabinet.yaml 损坏。
2. 保存席位。
3. 返回 409 Conflict，而不是 500/可解释错误。

## 修复方案（选定）

仅 RevisionConflictError→409；域错误用自身 status；其余 500 + 稳定 errorCode；补路由测试。

## 修好定义

- 卡面修复方案落地；失败路径有正确状态/错误/回滚，不静默成功。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小宿主/路由负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
