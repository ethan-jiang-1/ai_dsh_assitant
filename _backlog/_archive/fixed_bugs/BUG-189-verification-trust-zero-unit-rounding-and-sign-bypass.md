---
status: 已修
severity: P0
opened: 2026-12-03
---

# BUG-189：`verification-trust` 的 `0亿`/`0万` 舍入退化可让 `< 50` 伪造数字冒充 `host-recomputed`，且正数误匹配负数/日期、漏匹配 `1,500 万`

> 严重级别：P0（交付核验可信度伪造绕过 / 财务数字漏检与错判）｜发现：2026-12-03（Charter c3 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`verification-trust.ts`](../../../packages/cabinet-core/src/verify/verification-trust.ts#L46-L76) 的 `numberVariants` 将任意绝对值 `< 50` 的数字除以 `1e8` 并 `.toFixed(6)`，使任何非零伪造数（如 `42`、`37.5`、`9.9`）都生成 `'0 亿'` / `'0亿'` 变体；只要报告里出现一次 `0 亿`（如「外部新增融资：0 亿」），`assessSeatVerification` 就会将所有伪造声明判为 `host-recomputed`（界面显示「已机械复核」）。同时 `documentPrintsNumber` 的前瞻/后瞻未排除负号 `-`、多段版本号 `.1`，且 `万`/`亿` 变体未支持千分位分组（如 `1,500 万`）。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c3/repro-verification-trust.ts`：

```sh
npx tsx runtime/tmp/explore-c3/repro-verification-trust.ts
```

实际输出：

```text
=== 1. 0亿 / 0万 false-positive verification bypass ===
memoZeroYi: "# Q3 财务简报\n\n- 外部新增融资：0 亿\n"
forgedAssessment: {
  "checked": 3,
  "verified": ["虚构营收", "虚构毛利率", "虚构单价"],
  "mismatches": [],
  "trust": "host-recomputed"
}

=== 2. Negative / hyphenated number matching positive declared value ===
documentPrintsNumber(memoLoss, 500): true
documentPrintsNumber(memoLoss, 12): true
documentPrintsNumber("version 12.500.1", 12.5): true

=== 3. False negative on thousands-grouped 万/亿 ===
documentPrintsNumber(memoGroupedWan, 15_000_000): false
documentPrintsNumber(memoGroupedWan, 120_000_000_000): false
```

## 根因（读码确认）

1. [`verification-trust.ts`](../../../packages/cabinet-core/src/verify/verification-trust.ts#L48-L58) 的 `addUnit` 执行 `String(Number(unitValue.toFixed(6)))`：对任意 `value !== 0` 且 `|value| < 50`，`value / 100_000_000` 经 `.toFixed(6)` 后四舍五入为 `'0.000000'`，进而生成 `'0 亿'` 与 `'0亿'`；对 `|value| < 0.005` 生成 `'0 万'` / `'0万'`。
2. [`verification-trust.ts`](../../../packages/cabinet-core/src/verify/verification-trust.ts#L71-L72) 的正则 `(?<![\d.,])${escapeRegExp(variant)}${suffix}`：
   - 负向后瞻未排除 `-`，导致正数 `500` 匹配 `-500 万元`，日期 `2026-12-03` 中的 `-12` 匹配 `12`；
   - 小数变体后缀 `0*(?![\d])` 放行紧跟 `.1` 的版本号/IP 字符串（如 `12.500.1` 误匹配 `12.5`）；
   - `addUnit` 未生成 `toLocaleString('en-US')` 分组变体，导致合法高管写法 `1,500 万`、`1,200 亿` 在 `crossCheckDeclaredNumbers` 中被误判 `not-in-document`。

## 复现

1. 准备仅含 `- 外部新增融资：0 亿` 与 `- 净利润：-500 万元` 的交付正文。
2. 在 `verification.json` 声明 `{ label: '虚构营收', value: 42, kind: 'figure' }` 或 `{ label: '虚构利润', value: 500, kind: 'figure' }`。
3. 调用 `assessSeatVerification`（或 `verify_deliverable`），观察 `mismatches` 为空、`trust` 升格为 `'host-recomputed'`。

## 修复方案（候选，未选定）

- **方案 A（修复 `numberVariants` 零值退化/千分位与 `documentPrintsNumber` 符号/小数边界）**：
  - 仅当 `value === 0` 或 `Math.abs(unitValue) >= 1e-4`（或精准不退化为 `0`）时才产出 `万`/`亿` 变体，且同时生成千分位格式 `unitValue.toLocaleString('en-US', ...)`；
  - 对非负数要求后瞻不紧邻单独负号（排除负数与日期连字符，同时慎重测试中文连接场景如 `收入-500` 或范围），小数后缀排除 `(?:\.\d)` 避免命中多点号版本串。
  - **代价**：实现聚焦且保持现有 API，需对中文“减号 vs 破折号/日期”语料补对照单测。
- **方案 B（从正文抽取数值 Token + 单位倍率做结构化数值比对）**：
  - 扫描文档中的所有数值表达式（含符号、千分位、小数、`万`/`亿`/`%`），归一化为带符号数值集合后再与 `declared` 做精确容差比对。
  - **代价**：改动较大，但可从根源消灭字符串变体组合爆炸与正负边界漏洞。

## 修好定义

1. 非零值不再舍入生成 `0万`/`0亿` 被正文中的 `0` 误匹配放过；
2. `1,500 万` / `1,200 亿` 正常识别，而 `-500`、`-12.5`、`12.500.1` 不再被正数 `500` / `12.5` 误认为一致。

## 验收证据

- [verification-trust.ts](../../../packages/cabinet-core/src/verify/verification-trust.ts): `addUnit` 禁止非零 `value` 生成 `rounded === 0`；增加千分位格式变体；`documentPrintsNumber` 排除前置 `-` 与后续 `.\d` 多小数点串。
- [verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts): 新增 BUG-189 对抗与正向数字核验测试。
