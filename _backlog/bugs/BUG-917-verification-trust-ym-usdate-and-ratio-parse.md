---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-917：extractDocumentNumbers 从 YYYY-MM 与 MM/DD/YYYY 漏出年份/数字，且将 1200/12 吞作日期

> 严重级别：P1（核验可信度伪造（BUG-848 邻格））｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

## 抓法
围绕 Round-5 `BUG-848` 斜杠日期补丁做邻格探针（Node 24 实跑）。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/core/verify/verification-trust.ts:57-68` 的日期正则漏了 `YYYY-MM`、`MM/DD/YYYY`，且斜杠分支未校验月/日合法范围。
- 实跑探针输出：`P_VTRUST: {..., "ym":[2026],"usDate":[12,31,2026],"ratio":[100],...}`。

## 根因（读码确认）
- 日期屏蔽正则既漏常见格式（年月、美式月日年），又过度吞并合法数学除式 `1200/12`。

## 复现
1. 分别调用 `extractDocumentNumbers("2026-12")`、`extractDocumentNumbers("12/31/2026")`、`extractDocumentNumbers("单价 1200/12 = 100")`。

## 修复方案（候选，未选定）
- 方案 A：在日期正则中补 `YYYY-MM` 与 `MM/DD/YYYY`，同时限定月份为 `(?:0?[1-9]|1[0-2])`、日期为 `(?:0?[1-9]|[12]\d|3[01])`（代价：极小）。
- 方案 B：仅对 `YYYY-MM` 与 `MM/DD/YYYY` 增加负向剔除（代价：`1200/12` 比率仍会被吞）。
