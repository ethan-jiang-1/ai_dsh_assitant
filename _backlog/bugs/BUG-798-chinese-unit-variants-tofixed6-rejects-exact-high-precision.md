---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-798：中文单位变体只枚举 toFixed(6)：精确的 `1.23456789 亿` 被 documentPrintsNumber 判为不在正文

> 严重级别：P2（`1.23456789 亿` = 123456789 完全精确，却被判 false → crossCheck 报 not-in-document → verify_deliverable 失败；合同只要求相对 1e-9 容差）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

值域 / 表示轴：`addUnit` 用 `Number(unitValue.toFixed(6))` 再按 1e-9 容差过滤，超过 6 位小数的单位写法根本没被枚举。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe3.ts
```

## 现象与现场证据

```
"1.23456789亿" 123456789 => false
"1.23456789 亿" 123456789 => false
"123456789" 123456789 => true
"1.2345678亿" 123456789 => false
"1.23456789万" 12345.6789 => false
"7.5万" 75000 => true
```

- `verification-trust.ts:49-56`：`rounded = Number(unitValue.toFixed(6))`，误差超容差就 return。
- 相反证据：合同 security.md:21 写「中文万/亿变体须在相对 1e-9 容差内」；既有测试只测 `1.2 亿` / `1 亿`。

## 根因（读码确认）

- BUG-704 收紧容差后，只按 6 位小数生成变体；精度更高的合法写法没有变体。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round4/verify/probe3.ts` 第一行 → false。
2. 正文写 `1.23456789 亿`、figures value 123456789 → crossCheck not-in-document。
3. 换成 `1.2345678 亿` 也 false（这个正确，超出容差）。

## 修复方案（候选，未选定）

- 方案 A：按全精度 `String(unitValue)` 生成变体并保留 1e-9 比较（代价：变体数上升）。
- 方案 B：解析「数字+单位」token 后数值比较（代价：大改，可同时修 V1/V4/V5/V11）。
