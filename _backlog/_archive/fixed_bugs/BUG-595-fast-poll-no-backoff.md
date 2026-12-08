---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-595：fast 轮询由“未读/活跃”粘性状态驱动，永不休眠/退避；未知会话还额外触发全量 refresh

> 严重级别：P1（一个未读事项让客户端永久 30 次/分重轮询；新会话再叠加，笔记本发热/耗电）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- index.ts:58-68 fast = 有 running/approval 派发 或 任意 matter active/unread；unread 只有打开事项才清除。
- 无连续相同 payload 退避/抖动；poll 固定 2s/6s。
- api.ts:153-162 probeUnknownSession 对未知 sid 每 3s 发一次全量 refresh；probedSids 不清理。

## 根因（读码确认）

轮询节奏绑定用户未读状态，而不是真实活动；unknown session 用重端点探测。

## 复现

1. 留一个未读事项不点，静置 10 分钟。
2. 观察 30 次/分的全量 state；再开一个新原生会话，约 50 次/分。

## 修复方案（选定）

fast 仅用于真实 running 派发；连续相同 payload 退避 2→4→8→15s + jitter；probe 用轻量端点/一次后停；清理 probedSids。

## 修好定义

- 卡面修复落地；失败/负载路径可观察、可恢复，不静默假绿。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负载负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
