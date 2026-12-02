---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-136：`documentPrintsNumber` 正文数字回溯漏认中文无空格「万/亿」、财务 `.00` 尾零与三位小数千分位，误杀合规中文与财务交付

> 严重级别：P2（核验门禁假阴性误杀）｜发现：2026-12-02（RE-03 探索式测试 E3 蜕变探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
合规的中文高管备忘录与财务表普遍使用无空格 `7.5万元` / `5亿元`、带 `.00` 尾零的金额 `¥75,000.00` / `¥300.00` / `12.50%`、以及超过两位小数的千分位单耗 `1,234.567`。`documentPrintsNumber` 在上述写法下全部返回 `false`，导致合法交付被 `verify_deliverable` 报红或被阅读器降级为「席位自报」。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-01-arithmetic-and-trust.ts` 实测 `documentPrintsNumber`：

- `documentPrintsNumber('总额 7.5万元', 75000)` → **`false`**（仅带半角空格的 `'总额 7.5 万元'` 才返回 `true`）
- `documentPrintsNumber('营收 5亿元', 500000000)` → **`false`**
- `documentPrintsNumber('总额 ¥75,000.00', 75000)` → **`false`**
- `documentPrintsNumber('单价 ¥300.00', 300)` → **`false`**
- `documentPrintsNumber('余额 0.00 元', 0)` → **`false`**
- `documentPrintsNumber('占比 12.50%', 12.5)` → **`false`**
- `documentPrintsNumber('精确值 1,234.567 元', 1234.567)` → **`false`**

## 根因（读码确认）

1. [verification-trust.ts:48](../../packages/cabinet-core/src/verify/verification-trust.ts#L48)：`numberVariants` 仅生成 `String(value / 10_000).replace(/\.0+$/u, '') + ' 万'`（强制要求半角空格），未生成无空格 `7.5万`，也未处理 `亿` 单位。
2. [verification-trust.ts:50](../../packages/cabinet-core/src/verify/verification-trust.ts#L50)：非整数千分位写死 `value.toLocaleString('en-US', { maximumFractionDigits: 2 })`，将 `1234.567` 截断舍入为 `1,234.57`，导致正文里精确的 `1,234.567` 无法匹配。
3. [verification-trust.ts:62](../../packages/cabinet-core/src/verify/verification-trust.ts#L62)：正则负向前瞻 `(?![\d]|\.\d)` 将等值尾零格式（`.00`、`12.50`）一律当成不同数值拒绝。

## 复现

1. 在交付正文写入 `预算总额 7.5万元（¥75,000.00），单价 ¥300.00，精确单耗 1,234.567 元`。
2. 调用 `crossCheckDeclaredNumbers` 或 `verify_deliverable` 声明对应数值 `75000`、`300`、`1234.567`。
3. 观察三项全部返回 `not-in-document`，合规交付被误判失败或降级为 `seat-declared`。

## 修复方案（选定）

- **方案 A（推荐）**：在 `numberVariants` 中对 `万`/`亿` 放宽为可选空白（`\s*万` / `\s*亿`）；千分位格式化改用 `maximumFractionDigits: 20` 保留完整有效小数位；正则尾部允许等值尾零（整数允许 `(?:\.0+)?(?![\d])`，小数允许 `0*(?![\d])`），同时保留对 `17,500` vs `7500`、`300.5` vs `300` 的负向防误判。代价：正则略复杂，需补齐等值尾零与负例单测。
- **方案 B（未选，理由见下）**：改为词法抽取正文中的数值 token（支持千分位、中文 `万`/`亿` 缩放与尾零归一化）后按数值等价匹配。代价：需仔细处理日期/编号/版本号，防止误把非金额 token 当作匹配命中。

## 修好定义

1. 数字变体覆盖：无空格「万/亿」、带空格「万/亿」、保留真实精度的千分位（`1,234.567`）。
2. 等值尾零写法（`1,234.00`）视为同一数字；`.5`、`.50` 等不同数值仍不得蒙混。
3. 测试：`7.5万`、`1.2亿`、`1,234.567`、`1,234.00` 命中；`1,234.5`、`1,2345` 不命中。

## 验收证据

- 代码：`numberVariants` 生成带/不带空格的「万」「亿」与保留真实精度的千分位；`documentPrintsNumber` 的尾随前瞻只把「带非零小数的更长数字」判为不同数（`1,234.00` 等价）。
- 单测：`tests/core/verify-gates.spec.ts` 覆盖 `7.5万`、`7.5 万`、`1.2亿`、`1,234.567`、`1,234.00` 命中，`1,234.5`/`1,2345` 不命中。
