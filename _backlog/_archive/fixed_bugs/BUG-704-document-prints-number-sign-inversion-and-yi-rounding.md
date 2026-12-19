---
status: 已修
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-704：documentPrintsNumber 将负金额（-¥500 / -$500 / －500）误判为正数 +500 且允许 1 亿匹配 100,000,049

> 严重级别：P1（算术交叉核验可能放行正负颠倒（亏损变盈利）的交付数字）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S4 回归 4+1 绿 · verify/document 相关 5 suite 41/41 + routes 22/22 绿 · typecheck 5/5 ｜ 去向：none（修复与证据住本卡及新回归测试）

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

## 修好定义

1. documentPrintsNumber 对正数不匹配 -¥500 / -$500 / －500（含空白/货币符号变体），负值 -¥500 仍可匹配；Unicode 负号规范化扩至 U+FF0D。
2. 中文单位 万/亿 仅在舍入结果与声明值相对容差 1e-9 内时成立：1 亿 不再匹配 100,000,049，100,000,000 仍匹配。
3. 回归覆盖。

## 修复落地（2026-12-20）

- 变更：`src/core/verify/verification-trust.ts` 负号规范化扩至 U+FF0D，并在比较前把 `-¥500` / `$-500` 等归并为 `-500`；`addUnit` 加相对 1e-9 精度门槛，拒绝 `100,000,049` ↔ `1 亿`。
- 回归：`tests/core/round1-s4-verify.spec.ts` BUG-704：三种负金额、负值正配、亿/1.2亿 精度；原有 verify-gates 测试绿。
