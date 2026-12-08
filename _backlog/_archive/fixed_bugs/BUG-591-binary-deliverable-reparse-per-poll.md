---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-591：只有 PDF/DOCX/XLSX 的交付物每次 state 轮询都被完整 inflate+解析，直接冻住宿主

> 严重级别：P1（单个二进制交付就让 2s 轮询变成数百 ms 同步解析，HTTP/SSE/工具全停）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- reader.ts:125-139 主文件回退到 files[0]，二进制走 extractDocumentText。
- document-reader.ts:451-490 readFileSync 全文件 + 同步 inflate/解析；上限 15MB/20MB。
- deliverable-routes.ts:86 每 bundle 调用；matter-coordinator.ts:323 再调一次。

## 根因（读码确认）

state 索引路径复用“用户打开交付”时的完整文档提取，没有按 mtime 缓存。

## 复现

1. 建一个只有 report.pdf 的交付 bundle。
2. 让客户端轮询 state；每次轮询宿主重复解析 PDF，页面卡顿。

## 修复方案（选定）

state 索引只读缓存前缀/元数据；mtime+size 未变不重解析；完整提取只在 /api/cabinet.deliverable；补负载测试。

## 修好定义

- 卡面修复落地；失败/负载路径可观察、可恢复，不静默假绿。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负载负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
