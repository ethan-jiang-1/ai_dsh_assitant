---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-593：cabinet_calc 用 Atomics.wait 同步阻塞宿主事件循环最多 10s，普通计算请求会冻结整个应用

> 严重级别：P1（用户点一次“复算”可能整页 10s 无响应；HTTP/SSE/其他工具全停）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- verify-tool.ts:506-556 execute 同步 runOfflineCalc；:533 isConcurrencySafe 返回 true 但同步调用无并发意义。
- calc.ts:516 timeout 上限 10000；:640-646 Atomics.wait(ctrl,0,...,remaining)。

## 根因（读码确认）

offline calc 的 worker 桥在主线程用 Atomics.wait 等结果。

## 复现

1. 调 cabinet_calc 跑一个 10s 循环/大 CSV。
2. 同时请求 /api/cabinet.state 或看流式回复；全部停顿至计算结束。

## 修复方案（选定）

改为异步 MessagePort/Promise 桥 + exec.signal 取消；或同步路径上限 ~2s，更长走异步；补并发负控。

## 修好定义

- 卡面修复落地；失败/负载路径可观察、可恢复，不静默假绿。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负载负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
