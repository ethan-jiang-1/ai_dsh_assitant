---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-606：审计表固定 126/124/118/112px 列宽把时间、类型、工具静默省略，且无 title 可看全文

> 严重级别：P1（合规日志的关键字段不可恢复；en/de OS 下时间必被截）｜发现：2026-12-09（源码/计算证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- panels.module.css:188-223 .auditTbl table-layout:fixed, 前四列 nowrap+ellipsis, 宽度 126/124/118/112。
- cabinet-panel.tsx:1008-1011 td 无 title；fmtTime 在 en/de 为 20-21 字符。
- BUG-565 用 ellipsis 修了覆盖，反而保证长值被截。

## 根因（读码确认）

列宽按旧短时间/短工具名设定，没有内容自适应或全文提示。

## 复现

1. 切 en-US/de OS locale 打开审计。
2. 时间列显示 12/09/2026, 08:49:33 被截。
3. 工具列 cabinet_open_matter 被截；无 title。

## 修复方案（选定）

按内容加宽（时间 ≥160、类型 ≥180、工具 ≥150）或允许换行；td 加 title 全文；保留滚动容器。

## 修好定义

- 卡面修复落地；对比度/枚举/状态/空态/刷新语义可验证。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/视觉负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
