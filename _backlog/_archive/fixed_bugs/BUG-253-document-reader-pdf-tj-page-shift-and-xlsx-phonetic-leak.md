---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-253：`extractDocumentText` 漏提取 PDF `TJ` 数组、误标压缩流页码并把 XLSX `<rPh>` 拼音拼入单元格

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. PDF 提取器 `extractPdfLines` 存在三处连续失真：
   - 仅匹配 `(...) Tj/'/"` 运算符，忽略现代 PDF 广泛使用的文字定位数组 `[(...) -20 (...)] TJ`，导致 `TJ` 中的正文与数字被静默丢弃；
   - `textBlobs` 把未解压的原始 `latin1` 全文作为第 0 个元素且循环每次递增 `page += 1`，导致第 1 个 FlateDecode 压缩流中的文本被错误标为 `[Page 2]`；
   - 第 343 行写为 `if (chunks.length === 0) chunks.push(\`[Page \${page}]\`)`，导致从第 2 段文本流开始再也不会输出 `[Page N]` 页码标记，多页内容全部混作同一页。
2. XLSX 共享字符串提取器 `extractXlsxLines` 对每个 `<si>` 直接收集所有 `<t>` 节点，会把 `<rPh><t>...</t></rPh>` 中的注音/拼音假名直接拼在主文本后面（如 `東京` + `とうきょう` → `東京とうきょう`），污染表格检索与数字引用核验。

## 复现线索

1. 源码位置：
   - [document-reader.ts](../../../packages/cabinet-core/src/verify/document-reader.ts#L319-L350) `extractPdfLines`。
   - [document-reader.ts](../../../packages/cabinet-core/src/verify/document-reader.ts#L289-L315) `extractXlsxLines`。
2. `tsx` 实测 `extractDocumentText` 构造 2 个 FlateDecode 流 PDF（第 1 页含 `[(TJ-Val) -20 (Part2)] TJ (Page1Plain) Tj`，第 2 页含 `(Page2Plain) Tj`）与含 `<rPh>` 的 XLSX：
   - `[CORE] pdf: {"ok":true,...,"totalLines":3,"content":"L1: [Page 2]\nL2: Page1Plain\nL3: Page2Plain"}`（`TJ` 数组丢失，第 1 页标成 `[Page 2]`，第 2 页无页码标记）。
   - `[CORE] xlsx: {"ok":true,...,"totalLines":2,"content":"L1: [Sheet 1]\nL2: 東京とうきょう"}`

## 修复方案（候选，未选定）

- 在 `extractPdfLines` 中补充解析 `[...] TJ` 内的字符串字面量，仅统计真实内容流并按页树/内容流边界为每一页发射独立的 `[Page N]` 标记。
- 在 `extractXlsxLines` 解析 `<si>` 时先剥离 `<rPh>...</rPh>`（phonetic run）再提取 `<t>`。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
