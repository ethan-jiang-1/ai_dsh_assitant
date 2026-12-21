---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-798：中文单位变体只枚举 toFixed(6)：精确的 `1.23456789 亿` 被 documentPrintsNumber 判为不在正文

> 严重级别：P2（`1.23456789 亿` = 123456789 完全精确，却被判 false → crossCheck 报 not-in-document → verify_deliverable 失败；合同只要求相对 1e-9 容差）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r4-*.spec.ts + tests/host/round4-r4-verify-receipts.spec.ts 15/15 绿（修前 15 红） ｜ 去向：none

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

## 修好定义

- 值域：全精度中文单位写法 `1.23456789 亿`（=123456789）、`1.23456789万`（=12345.6789）、`1234.56789012万`（=12345678.9012）必须证明对应声明；`1.2345678 亿`（相对误差 >1e-9）仍为 false；`7.5万` 等既有正例仍为 true。见 `it('BUG-798: full-precision Chinese-unit spellings match exactly while out-of-tolerance rounded forms stay rejected')`。
- 表示：带/不带空格、千分位、尾零写法（`1.234567890 亿`）与紧贴写法同判；单位变体按全精度 `String(unitValue)` 生成而不是 `toFixed(6)`。见同一条 it 的尾零与空格断言（与 BUG-805 的尾零归一化共用）。
- 时序：不适用 — 纯函数、无状态/无 I/O。
- 相反证据：`tests/core/round1-s4-verify.spec.ts` BUG-704（`1 亿` 对 100000049 为 false、`1.2 亿` 为 true）与 `tests/core/verify-gates.spec.ts` BUG-136（`7.5万`/`7.5 万` true）必须继续绿：容忍 1e-9 以内，不得借「全精度」放宽。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/verify/verification-trust.ts` 的 `addUnit` 不再只由 `toFixed(6)` 派生变体：加入全精度 `String(unitValue)`、15 位有效数字 rounding（`12345.6789 / 10000 = 1.2345678900000001` 的浮点噪声回落为 `1.23456789`）、容差内 rounded 与千分位形式。
- 回归：`tests/core/round4-r4-verify-numbers.spec.ts` 的 `it('BUG-798: full-precision Chinese-unit spellings match exactly while out-of-tolerance rounded forms stay rejected')`。修前：`1.23456789 亿` 对 123456789 为 false 红 → 修后 true 绿；全 4 新文件修前 15/15 红、修后 15/15 绿。相邻 suite：`tests/core` 51 文件 348 passed。
