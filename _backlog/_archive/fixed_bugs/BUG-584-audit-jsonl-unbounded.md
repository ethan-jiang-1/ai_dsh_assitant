---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-584：审计 JSONL 无轮转，且每次 state 轮询都整文件 readFileSync+split，文件无界增长并阻塞宿主

> 严重级别：P1（隐私/性能：审计含路径与引文，永久保留；每 2s O(file) 同步读）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- ifc/audit.ts:18-23 appendIfcAuditEntry 无上限；:26-37 读取整文件再切最后 N。
- state-and-seat.ts:326 每次 /api/cabinet.state 调用；client/index.ts:63-70 每 2/6s 轮询。
- 对比 observability.ts:184-196 已有轮转。

## 根因（读码确认）

审计持久层只追加不轮转，读取不看尾部窗口。

## 复现

1. 造 20MB 审计文件。
2. 调一次 /api/cabinet.state；宿主同步读整文件。
3. 文件持续增长，无删除入口。

## 修复方案（选定）

按大小/行数轮转（保留 .1）；读取只读尾部 <=64KB；文档化保留上限。

## 修好定义

- 卡面修复方案落地；失败路径有正确状态/错误/回滚，不静默成功。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小宿主/路由负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
