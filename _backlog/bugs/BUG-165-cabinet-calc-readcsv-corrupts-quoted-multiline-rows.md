---
status: 排查中
severity: P2
opened: 2026-12-02
---

# BUG-165：`cabinet_calc` 的 `readCsv` 按换行硬切分再解析引号，遇 RFC 4180 单元格内换行静默截断并错位金额列

> 严重级别：P2（财务表格确定性核算静默算错）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：排查中

Excel 与财务系统导出的采购/报销 CSV 经常在「备注/说明」列包含带引号的单元格内换行（RFC 4180 标准合法 CSV）。实测表明 `cabinet_calc` 内置的 `readCsv` 会把单条跨行记录切碎成多条错位行并静默丢失金额列，导致后续聚合汇总少算或产生 `NaN` 且零报错。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-06-calc-sandbox-and-csv.ts` 读取合法 RFC 4180 CSV（含 `"Alice","line1\nline2","1,234.56"` 与 `"Bob","ok","500"`），实测 `readCsv('data.csv')` 返回 **3 行错位数据**（预期 2 行）：

```json
[
  { "name": "Alice", "note": "line1", "amount": "" },
  { "name": "line2,1", "note": "234.56", "amount": "" },
  { "name": "Bob", "note": "ok", "amount": "500" }
]
```

`Alice` 的金额 `1,234.56` 直接丢成空串并被拆碎进错误的第二行。

## 根因（读码确认）

[calc.ts:25-27](../../packages/cabinet-core/src/ifc/calc.ts#L25-L27)：`parseCsvSimple` 先执行 `text.split(/\r?\n/)` 按物理换行符硬切，再对每行调用 `splitRow`，未按 RFC 4180 在双引号状态内保留换行符。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-06-calc-sandbox-and-csv.ts`。
2. 观察第 2 节输出：`rowCount: 3`，Row 0 `amount: ""`，Row 1 `name: "line2,1", note: "234.56"`。

## 修复方案（候选，未选定）

- **方案 A（推荐）**：将 `parseCsvSimple` 重写为约 25 行零依赖单遍字符状态机（仅在 `!quoted` 时把 `\r\n`/`\n` 视作行分隔，在 `quoted` 内保留换行并正确处理 `""` 转义引号）。代价：无。
- **方案 B**：检测物理行内未闭合的双引号计数并合并后续行后再解析。缺点：遇跨行连续 `""` 转义时不如单遍状态机稳健。
