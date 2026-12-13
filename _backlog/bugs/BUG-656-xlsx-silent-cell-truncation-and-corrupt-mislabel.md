---
status: 排查中
severity: P1
opened: 2026-12-13
---

# BUG-656：`read_document` 对宽表 `.xlsx` 静默截断到 4096 个非空单元格（无 `truncated` 标记），且列号越界被误报为「ZIP 损坏」并整簿丢弃

> 严重级别：P1（数据完整性/可核验性：宽表被静默截断后仍以成功返回，模型与核验链路会把残缺数据当全文；单列越界让整本工作簿不可读且错误文案误导）｜发现：2026-12-13（真实 Harness `read_document` 执行 + 纯核 `extractDocumentLines` 实测，`probe-b-knowledge.ts` / `probe-f-host3.ts`）｜状态：排查中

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

## 修复方案（候选，未选定）

- **方案 A**：给 `ZipExtractResult` / `DocumentLinesResult` 增加 `truncatedCells?: number`（或复用 `budgetExceeded` 语义）并把计数透传到 `read_document` / `verify_deliverable` 的返回文本与 `truncated` 字段；同时把单列上限提到 OOXML 的 `XFD`(16,384)，`MAX_XLSX_CELLS_PER_ROW` 提高到与列上限一致或改为按输出字节预算截断（例如 256 KB）并如实标记。（代价：宽表输出体积变大，需要按行/字节预算控制返回长度。）
- **方案 B**：不改上限，但把「被丢弃的单元格数」写进行尾哨兵（如 `…[+904 cells omitted]`）并在 `read_document` 头部标注 `truncated: true`；列号越界单独返回 `Column reference out of OOXML limits (XFD)`，不再复用 ZIP 损坏文案。（代价：仍是截断语义，只是诚实化；列越界簿依旧不可读，但诊断准确。）

## 修好定义

<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
