---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-974：`growth/telemetry.ts` 允许原型键（`toString`/`constructor`）写入 `NaN→null` 并在畸形数组元素上抛出未捕获 `TypeError`

> 严重级别：P1（BUG-928 半修复：损坏计数静默传播，畸形 `goldenDeliverables`/`knowledgeGaps` 直接崩溃调用方）｜发现：2026-12-23（Round-7 对抗审计 · Squad 2 · Growth）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（42c9d3c4）检出 6 项问题并已全部原地修绿（76/76 + 10/10）｜去向：none

## 抓法
RE-31 属性/边界探针（原型键、负数/字符串计数、`[null]` 数组元素）。

## 现象与现场证据
- `recordGrowthHit(dir, 'skills', 'toString')` 落盘 `{"hits":null,"lastHitAt":"...","negativeCount":null}`（`constructor` 同理）。
- 负数/字符串计数后变为 `{"hits":-4,"negativeCount":"bad01"}`。
- `readGrowthTelemetry` 对 `[null]` 返回 `ok`，随后 `toggleGoldenDeliverable([null])` 与 `recordKnowledgeGap([null])` 分别抛出 `TypeError: Cannot read properties of null`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/growth/telemetry.ts:40-88,103-124,167-205`：`bumpCounter` 直接用普通对象 `map[key]`（未用 `Object.hasOwn` 或拒绝原型键），`readGrowthTelemetry` 未校验计数条目非负有限整数及数组元素对象形状。

## 复现
1. 调用 `recordGrowthHit(dir, 'skills', 'toString')` → 写入 `hits: null`。
2. 在 `shared/growth-telemetry.json` 写入 `goldenDeliverables: [null]`。
3. 调用 `toggleGoldenDeliverable` 或 `recordKnowledgeGap` → 抛出未捕获 `TypeError`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`readGrowthTelemetry` 完整校验全部计数条目（有限非负整数）与数组元素结构，违者返回 `corrupt(...)`；`bumpCounter` 使用 `Object.hasOwn` 并拒绝 `__proto__`/`constructor`/`prototype`。（代价：与 BUG-928 fail-closed 契约一致。）
- 方案 B：在各 mutator 内静默跳过/清洗坏元素。（代价：掩盖文件损坏。）
## 修好定义
- 值域：`schemaVersion !== 1`、负数/字符串/浮点计数、`[null]` 数组元素均返回 `corrupt`（`tests/core/v6-slice2-growth-core.spec.ts` BUG-974）。
- 表示：拒绝 `__proto__`/`constructor`/`prototype` 及 `Object.prototype` 原型键；`bumpCounter` 使用 `Object.hasOwn`。
- 时序：迁移 `readGrowthTelemetry` 至 `SafeBoundaryFs.open`，父目录 `shared/` 软链返回 `escaped` 且不崩溃下游 mutator。
- 相反证据：对齐 BUG-928 fail-closed 合同。
