---
status: 排查中
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-850：host-recomputed 回执行用 `toLocaleString` 把 1e-21 显示成 `0`：绿色复算表数值与正文不符

> 严重级别：P2（宿主已复算通过，但回执/绿表把通过的值显示成 0）｜发现：2026-12-22（Round-5 对抗审计）｜状态：排查中

## 抓法

Round-5 值域探针：构造 `1e-21` 的合法交付（正文写 `1e-21`，`script: '0.000000000000000000001'`），读 `parseDeliverableVerification` 的 rows 与 host receipt rows，看显示值。

```
node --import tsx/esm runtime/tmp/scratch/round5/verify/probe-receipt-tiny.ts
```

## 现象与现场证据

```
{
  "trust": "host-recomputed",
  "header": "1/1 算术核验通过",
  "rows": [ { "label": "概率", "value": "0", "ok": true } ]
}
document text declares 1e-21; receipt row value = "0"
```

- 源码：`packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts:313-314` 与 `packages/dsh-smart-assistant/src/host/verify-tool.ts:1191-1192` 都用 `entry.value.toLocaleString('en-US')` 造 rows。`(1e-21).toLocaleString('en-US') === '0'`。
- 相反证据：`tests/core/round4-r4-verify-numbers.spec.ts:104` 已钉住 `documentPrintsNumber('增长率为 0。', 1e-21) === false`（BUG-799 只修了比对方向，没修展示方向）；`docs/contracts/product.md:9`「宿主真实求值后与声明值比对…仅对宿主复算通过的记录展示绿色系统复算表」。

## 根因（读码确认）

`toLocaleString('en-US')` 在默认 `maximumFractionDigits: 3` 下把 `1e-21` 四舍五入为 `"0"`。比对用的是原数值（已通过），但回执行/绿表显示的是格式化后的 `"0"`，用户看到的系统复算值与正文和声明都不一致。

## 复现

1. 造交付：`README.md` = `# 概率报告\n\n概率 1e-21。\n`，`verification.json` figures `{label:'概率', value:1e-21, script:'0.000000000000000000001'}`。
2. `parseDeliverableVerification(...)` → `trust: "host-recomputed"`，`rows[0].value === "0"`。
3. `verify_deliverable` 的 receipt 走 `verify-tool.ts:1191-1192` 同一格式化，`/api/cabinet.deliverable` 的绿表同样显示 0。

## 修复方案（候选，未选定）

- 方案 A：格式化后回读校验——`Number(formatted)` 与原值超出 1e-9 相对误差则回退 `String(value)`。代价：行里出现科学计数法。
- 方案 B：在 core 加唯一 `formatVerifiedNumber(value)`，两条 rows 路径共用，覆盖 0 / 1e-21 / 大数 / 负数。代价：小 helper + 导入，但 SSOT 修两处。
- 方案 C：row 契约保留原始 number，由客户端格式化。代价：公共类型变更 + 客户端测试面改动。
