---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-805：整数中文单位写法带尾零（`1.0 万` / `1.0 亿`）不匹配——numberVariants 只生成 String(rounded)

> 严重级别：P2（正文写 `1.0 万`（10000）或 `1.0 亿`（100000000）时 documentPrintsNumber 为 false，variant 只枚举 `1 万`/`1万`/`10000`/`10,000`；金融文档常写 1.0 亿元）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r4-*.spec.ts + tests/host/round4-r4-verify-receipts.spec.ts 15/15 绿（修前 15 红） ｜ 去向：none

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

## 修好定义

- 值域：`1.0万` / `1.00 万` / `1.0 亿` / `1.50 万` 必须证明对应声明（10000 / 10000 / 100000000 / 15000）；`0.0万` 必须证明 0；`1.0 万` 不得证明 1；`100.0万元` 不得证明 100（既有断言）。见 `it('BUG-805: integer 万/亿 values also match trailing-zero decimal spellings')`。
- 表示：尾零写法（`1.0` / `1.00` / `1.50`）与紧贴写法、带空格、千分位、带 `元` 后缀同判；匹配前把中文单位前的十进制尾零归一（数值等价）。
- 时序：不适用 — 纯函数、无状态。
- 相反证据：`tests/core/verify-gates.spec.ts` BUG-370 的 `项目支出 100.0万元` 对 100 为 false、`tests/core/round1-s4-verify.spec.ts` BUG-704 的 `1 亿` 对 100000049 为 false 必须继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/verify/verification-trust.ts` 在变体匹配前把中文单位前的十进制尾零归一（`1.0 万` → `1 万`、`1.50 亿` → `1.5 亿`），再走既有单位变体；量级守卫不变。
- 回归：`tests/core/round4-r4-verify-numbers.spec.ts` 的 `it('BUG-805: integer 万/亿 values also match trailing-zero decimal spellings')`。修前：`1.0万` 对 10000 为 false 红 → 修后 true 绿；全 4 新文件修前 15/15 红、修后 15/15 绿。相邻 suite：`tests/core` 51 文件 348 passed。
