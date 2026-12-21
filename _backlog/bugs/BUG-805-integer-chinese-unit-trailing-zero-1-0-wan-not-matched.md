---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-805：整数中文单位写法带尾零（`1.0 万` / `1.0 亿`）不匹配——numberVariants 只生成 String(rounded)

> 严重级别：P2（正文写 `1.0 万`（10000）或 `1.0 亿`（100000000）时 documentPrintsNumber 为 false，variant 只枚举 `1 万`/`1万`/`10000`/`10,000`；金融文档常写 1.0 亿元）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

表示轴：`verification-trust.ts:57-64` 的 `plain = String(rounded)` 对整数只 add `1 万` 等，没有 `1.0` 形式。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe7.ts
```

## 现象与现场证据

```
"1.0万" 10000 => false
"1.00 万" 10000 => false
"1.0 亿" 100000000 => false
"0.0 亿" 0 => true
"0.0万" 0 => false
```

- `verification-trust.ts:57-64`：`plain = String(rounded)`，只 add plain 与 grouped；整数没有带小数点变体。
- 相反证据：合同「中文万/亿变体须在相对 1e-9 容差内」；BUG-136 注释「plain, thousands-grouped with the value's real precision」；既有测试只测 `1.2 亿` 与 `1 亿`。

## 根因（读码确认）

- 对整数的「带尾零小数」同值写法未枚举。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round4/verify/probe7.ts` → 前三行 false。
2. 正文 `总营收 1.0 亿元`，figures value 100000000 → crossCheck not-in-document。

## 修复方案（候选，未选定）

- 方案 A：`addUnit` 对整数也加入 `toFixed(1)` 等形式并按容差校验（代价：变体数增加）。
- 方案 B：结构性 token 解析后数值比较（同 V4）。
