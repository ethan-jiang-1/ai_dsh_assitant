---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-643：`.xlsx` 单元格列号无上限校验触发 `RangeError: Invalid array length`，击穿文档读取/源文件路由/知识入库并清空全文索引

> 严重级别：P1（畸形或大列号 `.xlsx` 仅 210 字节即可触发未捕获 `RangeError`、阻断多条产品链路并删除 `kb-index.db`）｜发现：2026-12-13（E2E 实测）｜状态：已修 ｜ 去向：none ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- [`document-reader.ts`](../../../packages/dsh-smart-assistant/src/core/verify/document-reader.ts#L344-L348) 的 `extractXlsxLines` 解析 `<c r="ZZZZZZ1">` 时：
  ```ts
  const colLetters = (refMatch?.[1] ?? refMatch?.[2])?.toUpperCase()
  const targetIdx = colLetters !== undefined ? columnLettersToIndex(colLetters) : cells.length
  while (cells.length < targetIdx) cells.push('')
  ```
  未对 `colLetters` 长度（Excel 规范最大列为 3 字母 `XFD` = 16,383）或 `targetIdx` 上限做校验。当 `r="ZZZZZZ1"` 时 `targetIdx = 308,915,775`，`cells.push('')` 直接抛 **`RangeError: Invalid array length`**（而若构造稍小的 `<c r="ZZZZZ1">` = 12,356,629 并重复多行，则会触发大内存分配/V8 OOM）。
- 使用仅 210 字节的 `oom.xlsx` 实测全链路表现：
  1. `extractDocumentLines` 子进程直接未捕获异常退出（`status: 1`，`RangeError: Invalid array length at Array.push` at `document-reader.ts:347`）；
  2. `read_document` 工具调用返回 `{ isError: true, error: { message: "Invalid array length" } }`；
  3. `growth.ingestKnowledgeFile` 未捕获异常崩溃并抛出 `RangeError: Invalid array length`；
  4. `GET /api/cabinet.source?target=inbox/oom.xlsx` 返回 HTTP **`400` 空响应体**（[`handleSource`](../../../packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts#L346-L365) 同步未捕获抛出）；
  5. [`index-engine.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts#L587-L641) 的 `CabinetKnowledgeIndex.search` 在 `try` 中调用 `syncFiles -> extractDocumentLines` 抛异常后，在 `catch` 块中调用 **`removeDbFiles(this.dbPath)` 删掉整个 `kb-index.db`**，随后落入未包 `try/catch` 的纯 JS `lexical-fallback` 分支再次调用 `extractDocumentLines` 直接崩溃。

## 根因（读码确认）

- [`document-reader.ts`](../../../packages/dsh-smart-assistant/src/core/verify/document-reader.ts#L310-L359) 既未限制 `colLetters` 长度/最大值，也未以稀疏 Map 存储整行非空列并限定最大有效列跨度，导致任意大列坐标都会触发密集数组 `while (cells.length < targetIdx) cells.push('')` 爆炸或 `RangeError`。

## 复现

1. 用 `probe-regressions-and-core-security.ts` 与 `probe-extra-checks.ts` 生成最小 ZIP 格式 `.xlsx`（`xl/worksheets/sheet1.xml` 含 `<c r="ZZZZZZ1"><v>1</v></c>`，总大小 210 字节）。
2. 将其放入 `<deskDir>/inbox/oom.xlsx` 或知识库集合目录。
3. 分别执行 `extractDocumentLines`、调用 `GET /api/cabinet.source?target=inbox/oom.xlsx`、`growth.ingestKnowledgeFile` 与 `kb_search` 并观察异常与 `kb-index.db` 被删行为。

## 修复方案（候选，未选定）

- **方案 A**：在 `extractXlsxLines` 中限定合理最大列索引（如 Excel OOXML 上限 `XFD` = `16_384` 且拒绝超限/畸形列引用或改用按列索引排序的稀疏 Map 仅拼接实际有值的列，`maxColGap` 超限时降级压缩空列，同时保证 `extractDocumentLines` 对解析畸形文件安全返回 `{ ok: false, error }` 而不抛未捕获异常）。（代价：超过 16,384 列的非标表格会按上限截断或压缩空列，无性能回归。）
- **方案 B**：改用稀疏 `Map<number, string>` 收集每行出现的列号，输出时仅在列间隔 `<= MAX_PAD_COLS`（如 64）内补 `\t`，超出直接省略多余空白，且在 `readZipEntries` / `extractXlsxLines` 外层兜底捕获异常返回 `corrupt: true`。（代价：超宽稀疏表输出对齐略简化，但彻底杜绝稀疏内存/数组炸弹且兼容性最好。）

## 修好定义
- `extractXlsxLines` 对列字母与索引施加 Excel OOXML XFD 上限（`MAX_XLSX_COL_INDEX = 16_383`、`MAX_XLSX_CELLS_PER_ROW = 4_096`）并用稀疏 `Map` 与 `MAX_XLSX_COL_GAP = 64` 组装行文本，超限列返回 `corrupt: true`；`extractDocumentLines` 统一兜底捕获 Office/PDF 提取异常返回 `{ ok: false, error }`；
- 畸形 `.xlsx` 在 `read_document`、`/api/cabinet.source`（返回结构化 JSON 422）、`ingest_knowledge` 与 `kb_search`（不删库、不影响同库正常集合检索）全链路安全降级不崩溃；
- `tests/core/{document-reader-limits,knowledge-and-ifc}.spec.ts` 与 `tests/host/cabinet-routes.spec.ts` 覆盖超限列与正常宽稀疏表负控。

## 落地结果
- 已在 [`document-reader.ts`](../../../packages/dsh-smart-assistant/src/core/verify/document-reader.ts) 合并落地稀疏 `Map` 列上限与统一异常兜底（[`index-engine.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts) 既有 `safeExtractDocumentLines` 保持隔离不删库，[`deliverable-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts) 正常返回 JSON 422）；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui` 与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
