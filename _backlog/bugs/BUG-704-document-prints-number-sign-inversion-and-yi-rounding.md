---
status: 排查中
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-704：documentPrintsNumber 将负金额（-¥500 / -$500 / －500）误判为正数 +500 且允许 1 亿匹配 100,000,049

> 严重级别：P1（算术交叉核验可能放行正负颠倒（亏损变盈利）的交付数字）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

合同定向探索：用 tsx 临时脚本直调 `documentPrintsNumber` 传入 `'净亏损 -¥500'`/`'Net loss -$500'`/`'亏损 －500'`/`'营收 1 亿'` 等，实跑负金额全部匹配 `+500`、`1 亿` 匹配 `100,000,049`。

## 现象与现场证据
- 读码检查 [verification-trust.ts](../../packages/dsh-smart-assistant/src/core/verify/verification-trust.ts#L76-L123)。
- 实跑 PoC（`P13_prints_num`）：`documentPrintsNumber("净亏损 -¥500", 500)` -> `true`；`documentPrintsNumber("Net loss -$500", 500)` -> `true`；`documentPrintsNumber("亏损 －500", 500)` -> `true`；`documentPrintsNumber("营收 1 亿", 100000049)` -> `true`。

## 根因（读码确认）
- 提取正则未把 `-¥`/`-$`/全角负号 `－` 识别为负号前缀；中文单位「亿/万」的舍入容差未按正文声明精度收紧。

## 复现
1. 对上述 4 组输入调用 `documentPrintsNumber`，观察全部返回 `true`。

## 修复方案（候选，未选定）
- 方案 A：前导符号正则覆盖 `[-－−]\s*[¥￥$€£]?` 与货币前负号以执行带符号比对，并收紧单位换算容差（代价：需校准 `2025-500` 等连接号边界）。
- 方案 B：改为小型词法分词器解析「可选负号 + 货币符 + 数字 + 单位」，严格区分范围连字符与一元负号（代价：代码量略增，精度最高）。
