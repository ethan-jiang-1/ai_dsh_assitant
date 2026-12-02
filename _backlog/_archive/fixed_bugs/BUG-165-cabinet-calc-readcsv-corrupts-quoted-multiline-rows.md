---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-165：`cabinet_calc` 的 `readCsv` 按换行硬切分再解析引号，遇 RFC 4180 单元格内换行静默截断并错位金额列

> 严重级别：P2（财务表格确定性核算静默算错）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：修复落地｜审查：agent — tests/core/bug-165-calc-csv-rfc4180.spec.ts 修前 7 红 / 修后 9 绿，typecheck 通过｜去向：none
> 可关闭：是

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

## 修复方案（选定：方案 A，已落地）

选定方案 A，并把它推到「解析器住进 realm bootstrap」这一层：`readCsv` 只向桥要原文，单遍状态机在沙箱 realm 内解析。理由是本沙箱的硬契约是宿主只交字符串、不交 helper 或对象（BUG-137），所以宿主侧 `parseCsvSimple` 与桥上的 `readCsv` 分支一并删除。

- 只有引号外的 `,` 与换行是结构字符；引号内换行是数据（`\r\n` / `\r` / `\n` 统一归一为 `\n`），`""` 还原为一个 `"`。
- 引号内空白原样保留；未加引号的单元格照旧 `trim`；收引号与分隔符之间的多余空白丢弃。
- 单元格中途的引号按字面量处理（`5" NPS` 不再翻转引号状态）；未闭合的引号字段直接报 `unterminated quoted field …`，不再静默把后续行并进同一格。
- 物理空行照旧跳过；空文件/仅表头返回 `[]`，返回形状 `Record<string, string>[]` 一条不变。

方案 B（按引号计数合并物理行）未选：跨行连续 `""` 与引号内逗号的边界仍含糊，还要多扫一遍文本。

## 修好定义

1. 含「引号内逗号 + 单元格内换行 + 双写引号」的合法 RFC 4180 CSV 经 `readCsv` 后，行数与列位与文件一致——复现探针里那两行（`Alice` / `Bob`）必须仍是 **2 行**，`Alice.amount` 必须是 `1,234.56`，不得再出现 `line2,1` 这种错位行。
2. 单元格内换行归一为 `\n`；引号内逗号不切列；`""` 还原为单个 `"`；引号内空白原样保留，未加引号单元格继续 `trim`。
3. 未闭合的引号字段必须显式失败并给出可读原因（`unterminated quoted field`），不允许静默截断或把余下内容并进最后一格。
4. 返回形状不变：`Record<string, string>[]`，首行为表头，物理空行跳过，空文件/仅表头返回 `[]`。
5. 解析器住在 realm bootstrap 内，宿主桥仍只传字符串；`filesRead` 照旧记录被读文件；BUG-137 的逃逸与 `Object.prototype` 污染负例全绿。
6. 新增 `tests/core/bug-165-calc-csv-rfc4180.spec.ts` 覆盖第 1–4 条，且这组断言在修前实现上实测为红。

## 验收证据

- 代码：`packages/cabinet-core/src/ifc/calc.ts` —— `readCsv` 改为「向桥要原文 → realm 内单遍状态机 → 表头映射」；宿主侧 `parseCsvSimple` 与桥上的 `readCsv` 分支删除。`CALC_BOOTSTRAP` 只新增 `parseCsvRows` / `csvRecords` 两个闭包函数，没有新增任何全局或宿主 helper，桥的入参仍是 `(kind, path)` 字符串。
- 修前（`git show HEAD:` 取回旧实现 + 新 spec 同跑）：`node checks/test/run.mjs --lane spec tests/core/bug-165-calc-csv-rfc4180.spec.ts tests/core/bug-166-citations-evidence.spec.ts` → `Tests 11 failed | 3 passed (14)`；本卡 7 条用例红（多行单元格、金额聚合、CR 行尾、引号内空白、`5" NPS` 字面引号、未闭合引号全部失败）。
- 修后：同命令 → `14 passed (14)`；本卡 `✓ tests/core/bug-165-calc-csv-rfc4180.spec.ts (9 tests)`。
- 邻居回归：`node checks/test/run.mjs --lane spec tests/core/ifc-and-calc.spec.ts tests/core/verify-gates.spec.ts tests/core/brain-and-verify.spec.ts tests/core/verify-reader.spec.ts tests/core/bug-109-114-contracts.spec.ts` → 全绿（本切片实测 `44 passed (44)`；随后并发落地的 BUG-168 用例使其增至 `47 passed (47)`，同轮复跑仍全绿；含 BUG-137 沙箱逃逸/污染负例与 `cabinet_calc` 原有 CSV 算术用例）。
- `pnpm --filter cabinet-core run typecheck` → 通过；`pnpm typecheck` → 通过。
- 残余风险：未闭合引号从「静默算错」变成「明确拒绝」，若上游恰好产出半截引号的 CSV 会直接失败——这是刻意取舍；UTF-8 BOM 仍会并入首个表头（历史行为，本卡未处理）；表头重复时后者覆盖前者，仍是历史行为。
