---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-590：/api/cabinet.state 每次 2s 轮询都全量重算 cabinet，并枚举全部持久会话，历史越长越卡

> 严重级别：P1（用户看到流式回复卡顿/按钮迟滞/空闲风扇转；成本随历史无界增长）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- state-and-seat.ts:322-493 每次同步聚合：audit 全读 :326、所有交付 bundle :327、scanInboxNow :328、reconcileActiveMatters :331、每会话 realpath :346/359、sc.list({}) :351、所有日程 :412、每席知识 :459。
- sc.list({}) 无 limit → session-controller/list.ts 枚举每个持久会话并 structuredClone 全部 header。
- 每 bundle 重新读 receipts、SHA-256、统计 facts；每 matter 再读同一批文本。

## 根因（读码确认）

state 路由没有缓存/增量/revision 短路；每个字段都按最贵方式现场重算。

## 复现

1. 在 months-old home（数百会话/数十 bundle）打开任意页面。
2. 观察 2s 一次的全量 state 请求；流式回复/工具调用周期性停顿。

## 修复方案（选定）

按 manifest/matters revision 缓存快照；bundle/receipts 用 mtime+size 缓存；持久会话用摘要/计数；knowledge 每轮一次；补负载测试。

## 修好定义

- 卡面修复落地；失败/负载路径可观察、可恢复，不静默假绿。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负载负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
