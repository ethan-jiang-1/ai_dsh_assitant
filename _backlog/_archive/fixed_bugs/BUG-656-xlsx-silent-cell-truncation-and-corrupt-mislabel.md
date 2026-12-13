---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-656：`read_document` 对宽表 `.xlsx` 静默截断到 4096 个非空单元格（无 `truncated` 标记），且列号越界被误报为「ZIP 损坏」并整簿丢弃

> 严重级别：P1（数据完整性/可核验性：宽表被静默截断后仍以成功返回，模型与核验链路会把残缺数据当全文；单列越界让整本工作簿不可读且错误文案误导）｜发现：2026-12-13（真实 Harness `read_document` 执行 + 纯核 `extractDocumentLines` 实测，`probe-b-knowledge.ts` / `probe-f-host3.ts`）｜状态：已修 ｜ 审查：agent — `pnpm lint` + `pnpm dup` + 59 spec 文件 541/541 + `pnpm verify` 17/17 ｜ 去向：none

## 现象与现场证据

- 构造一行 **5000 个非空单元格** 的合法 `.xlsx`（`xl/worksheets/sheet1.xml` 中 `<c r="A1">…` 到 `<c r="…1">`），经真实 `read_document` 工具读取（`probe-f-host3.ts` 的 `F4.wide`）：

  ```json
  "wide": {
    "isError": false,
    "text": "[xlsx | /.../inbox/wide.xlsx | lines=2]\n<untrusted_external_data ...>\nL1: [Sheet 1]\nL2: 0\t1\t2\t…\t4093\t4094\t4095",
    "has4999": false,
    "has4095": true
  }
  ```

  即返回 `isError: false`、无 `truncated` 字段，**4999 及之后的 904 个单元格被静默丢弃**；纯核层同样确认只剩 4096 个：

  ```json
  "many2": { "ok": true, "lineCount": 2, "cellCount": 4096,
             "lastChars": "\t4088\t4089\t4090\t4091\t4092\t4093\t4094\t4095" }
  ```

- 另一个 210 字节、**ZIP 结构完全合法**、只有列引用越界（`<c r="ZZZZZZ1">`）的 `.xlsx` 被报成 **ZIP 损坏**并整簿丢弃：

  ```json
  // extractDocumentLines
  { "ok": false, "error": "Corrupt or invalid XLSX ZIP archive" }
  // /api/cabinet.source
  HTTP 422 { "ok": false, "errorCode": "unreadable", "reason": "Corrupt or invalid XLSX ZIP archive" }
  ```

  （`BUG-643` 修复前该文件抛 `RangeError` 并击穿多链路；修复后不再崩，但把「单元格列号越界」误诊成「ZIP 损坏」。）

- 附：prev 行的 96 列间隔被 `MAX_XLSX_COL_GAP` 钳到 64 个 tab（`gapLines` 输出 64 个 `\t`），列对齐信息同样无声丢失。

## 根因（读码确认）

- [`document-reader.ts`](../../packages/dsh-smart-assistant/src/core/verify/document-reader.ts#L311-L312) 新增两个静默上限：`MAX_XLSX_COL_GAP = 64`、`MAX_XLSX_CELLS_PER_ROW = 4_096`（后者小于 OOXML 规范上限 `XFD` = 16,384）。
- [`document-reader.ts`](../../packages/dsh-smart-assistant/src/core/verify/document-reader.ts#L370-L372) 的写入条件 `if (val !== '' && rowCells.size < MAX_XLSX_CELLS_PER_ROW) rowCells.set(...)`：**超出直接丢**，既不报错也不向外传递「已截断」信号；`ZipExtractResult` 只有 `lines/corrupt` 两个字段，没有 `truncated` 通道（对比 `extractDocumentLines` 对文本/PDF 有 `budgetExceeded`）。
- [`document-reader.ts`](../../packages/dsh-smart-assistant/src/core/verify/document-reader.ts#L355-L360) 对列号非法一律 `return { lines: [], corrupt: true }`，而 `corrupt` 在 [`document-reader.ts`](../../packages/dsh-smart-assistant/src/core/verify/document-reader.ts#L483-L487) 被统一渲染为 `Corrupt or invalid XLSX ZIP archive`，于是「列号越界」与「ZIP 损坏」共用一个文案。

## 复现

1. 生成宽表：`<row r="1">` 内放 5000 个非空 `<c r="<列名>1"><v>i</v></c>`（列名按 A..XFD 生成），写成 `inbox/wide.xlsx`。
2. 在任一席位会话调用 `read_document({ file_path: 'inbox/wide.xlsx' })` → 返回成功但内容止于 `4095`，无截断标记。
3. 生成列越界簿：`<row r="1"><c r="ZZZZZZ1"><v>1</v></c></row>`，写成 `inbox/bomb.xlsx`，再 `read_document` / `/api/cabinet.source?target=inbox/bomb.xlsx` → `Corrupt or invalid XLSX ZIP archive`。
4. 或跑 `pnpm exec tsx runtime/tmp/scratch/e2e-round3/probe-f-host3.ts`（F4）与 `probe-b-knowledge.ts`（B6）。

## 修复方案（选定：方案 A 的严格版 —— 上限提到真上限，剩下的截断必须自报）

- **删掉不可达的每行上限**：`MAX_XLSX_CELLS_PER_ROW = 4_096` 小于 OOXML 的 `XFD`（16,384 列），既是静默丢数据的根源，又比规范更严。改为按整簿预算 `MAX_XLSX_CELLS_PER_DOCUMENT = 400_000` 计（真实工作簿可触达），每行仍受 16,384 列的物理上限。
- **新增诚实通道**：`ZipExtractResult` 增 `omittedCells?: number` 与 `columnOverflow?: { ref, limit }`；`DocumentLinesResult.ok` / `DocumentExtractResult` 增 `omittedCells?`；`formatDocumentLineWindow` 在 `omittedCells > 0` 时置 `truncated: true` 并追加行尾哨兵 `…[+N cells omitted by the document cell budget]`；`read_document` 的渲染头追加 `N cells omitted` 并在 output schema 暴露 `omittedCells`。
- **列号越界与 ZIP 损坏分开**：越界单元格返回 `Cell reference "ZZZZZZ1" is outside the XLSX grid (maximum 16384 columns, XFD); the workbook is not corrupt, that cell is.`，真损坏仍报 `Corrupt or invalid XLSX ZIP archive`。
- **间隙钳位不静默**：`MAX_XLSX_COL_GAP` 钳位处输出 `[+N cols]` 标记，列对齐信息不再无声丢失。
- 不选方案 B（只改文案不改上限）：它保留了 4,096 的静默截断，而"宽表 5,000 单元格"是合法输入，正确做法是能读就全读。

## 修好定义

- 5,000 个非空单元格的合法宽表：`read_document` / `extractDocumentText` 返回 `omittedCells === undefined`、`truncated === false`，正文含 `4999`（不再止于 `4095`）。
- 超出整簿 400,000 单元格预算的表：`omittedCells > 0`、`truncated === true`、正文含 `…[+N cells omitted by the document cell budget]` 哨兵，`read_document` 渲染头含 `N cells omitted`。
- 列引用 `ZZZZZZ1` 的合法 ZIP：错误文案含 `ZZZZZZ1` 与 `16384`、不含 `Corrupt or invalid`；真损坏的 ZIP 仍含 `Corrupt or invalid`。
- 间隔被钳位的行含 `[+N cols]` 标记。

## 修复落地

- 代码：[`document-reader.ts`](../../../packages/dsh-smart-assistant/src/core/verify/document-reader.ts) 的 `MAX_XLSX_CELLS_PER_DOCUMENT`、`omittedCells` / `columnOverflow` 通道、间隙标记与两种错误文案；[`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) 的 `read_document` output schema 与渲染头。
- 回归测试：`tests/core/document-reader-limits.spec.ts` 新增 4 条（宽表全长、触达预算、列越界 vs ZIP 损坏、间隙标记）。
- 证据（2026-12-14）：该 spec 17/17；core+host+client 59 文件 **541/541**；`pnpm verify` 17/17；lint/dup 干净。
- 残余取舍：整簿 400,000 单元格预算仍是上限（约 400 万字符的纯文本），触及即如实标记而非静默；真正的输出长度约束仍由 `maxChars`（默认 24,000）负责，且同样置 `truncated`。
