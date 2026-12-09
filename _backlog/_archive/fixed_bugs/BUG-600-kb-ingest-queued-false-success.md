---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-600：「收入资料库」在未可信会话里只排队未落盘，却提示「已收入并即时检索」

> 严重级别：P1（导入假成功：用户以为已入库，kb_search 0 命中）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- growth-slots.tsx:199-210 忽略响应，任何 resolve 都 toast 已收入并可即时检索。
- growth-routes.ts:81-110 返回 status applied|pending。
- growth-coordinator.ts:592 shouldApplyNow=confirm && !untrusted && !confidentialLeakRisk；否则 status:pending 且不 ingestFileIntoKnowledgeDir。

## 根因（读码确认）

客户端只看 resolve 成功，不看 status。

## 复现

1. 让会话读取外部网页（untrusted taint）。
2. 对交付点收入资料库。
3. 看到成功；shared/knowledge 无文件；搜索 0 命中。

## 修复方案（选定）

按响应 status 分支：applied 才报成功；pending 报「已排队待确认」并给前往批准的入口。

## 修好定义

- 卡面修复落地；写操作有真实成功/失败/排队语义，读操作不假空。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
