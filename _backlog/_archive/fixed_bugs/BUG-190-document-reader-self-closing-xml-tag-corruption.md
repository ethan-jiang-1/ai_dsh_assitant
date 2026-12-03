---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-190：`document-reader` 遇到 XML 自闭合标签（`<c .../>`、`<w:t/>` 等）时吞掉兄弟节点并损坏 `.xlsx`/`.docx`/`.pptx` 提取文本

> 严重级别：P1（只读文档解析数据损坏 / 表格与数字错位）｜发现：2026-12-03（Charter c3 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`document-reader.ts`](../../../packages/cabinet-core/src/verify/document-reader.ts#L191-L246) 在提取 `.docx`（`<w:t\b[^>]*>([\s\S]*?)<\/w:t>`）、`.pptx`（`<a:t\b[^>]*>...<\/a:t>`）以及 `.xlsx`（`<c\b([^>]*)>([\s\S]*?)<\/c>` 和 `<t\b[^>]*>...<\/t>`）时，以 `[^>]*` 匹配属性部分，会直接跨越自闭合空标签的 `/>` 一路吞并到下一个兄弟闭合标签 `</...>`，导致 `.xlsx` 把数字单元格错当成共享字符串索引、共享字符串单元格退化成裸下标数字，`.docx` 漏出原始 XML 闭合标签碎片。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c3/repro-document-reader-xml.ts`：

```sh
npx tsx runtime/tmp/explore-c3/repro-document-reader-xml.ts
```

实际输出：

```text
=== XLSX self-closing <c .../> bug ===
L1: [Sheet 1]
L2: WRONG_STRING
L3: 1
=== DOCX self-closing <w:t/> bug ===
L1: </w:r><w:r><w:t>Real text
```

第一行空单元格 `<c r="A1" t="s"/>` 与紧随的数值单元格 `<c r="B1"><v>0</v></c>` 合并，使 `0` 被错解为 `sharedStrings[0]`（`WRONG_STRING`）；第二行 `<c r="A2" s="1"/><c r="B2" t="s"><v>1</v></c>` 丢失 `t="s"` 属性输出原始索引 `1`；`.docx` 空文本运行 `<w:t/>` 后跟随 `<w:t>Real text</w:t>` 则直接吐出 `</w:r><w:r><w:t>Real text`。

## 根因（读码确认）

[`document-reader.ts`](../../../packages/cabinet-core/src/verify/document-reader.ts#L191)（`extractDocxLines`）、[`207`](../../../packages/cabinet-core/src/verify/document-reader.ts#L207)（`extractPptxLines`）、[`225`](../../../packages/cabinet-core/src/verify/document-reader.ts#L225)（`sharedStrings`）与 [`236`](../../../packages/cabinet-core/src/verify/document-reader.ts#L236)（`extractXlsxLines`）均使用 `[^>]*>` 配对开标签与 `</tag>`，未排除以 `/>` 结尾的 XML 自闭合空元素（Office Open XML 中空单元格 `<c r="A1" s="1"/>` 与空 `<w:t/>` 极为常见）。

## 复现

1. 构造含 `<row r="1"><c r="A1" t="s"/><c r="B1"><v>0</v></c></row>` 与 `<row r="2"><c r="A2" s="1"/><c r="B2" t="s"><v>1</v></c></row>` 的最小 `.xlsx`（`sharedStrings = ['WRONG_STRING', 'Q3_REVENUE']`），以及含 `<w:p><w:r><w:t/></w:r><w:r><w:t>Real text</w:t></w:r></w:p>` 的 `.docx`。
2. 调用 `extractDocumentText(filePath)`。
3. 观察 `.xlsx` 输出 `WRONG_STRING` 与 `1`（而非 `0` 与 `Q3_REVENUE`），`.docx` 输出含原始 `</w:r><w:r><w:t>` 标签文本。

## 修复方案（候选，未选定）

- **方案 A（抽取前先剥离自闭合空标签，或使用非自闭合开标签模式）**：
  - 在解析前先将 `<(?:c|w:t|a:t|t)\b(?:"[^"]*"|'[^']*'|[^>"'])*\/>` 替换为空，或改用不匹配 `/>` 结尾的开标签模式；注意属性引号内出现 `>` 的情况。
  - **代价**：实现简单且无回溯风险，保持现有提取结构与性能。
- **方案 B（编写轻量线性 XML 元素扫描器提取 `<c>` / `<w:t>` / `<a:t>` / `<t>`）**：
  - 用不到 40 行的状态机逐标签扫描属性和文本内容。
  - **代价**：代码略增，但彻底摆脱 XML 正则边角问题（注释、CDATA、引号内 `>`、`/>`）。

## 修好定义

1. `.docx`/`.pptx`/`.xlsx` 遇 `<w:t/>`、`<a:t/>`、`<t/>` 等自闭合标签及引号内 `>` 属性时不再吞并后续兄弟节点或错位单元格列；
2. 常见实体与正常多段落/多工作表提取精确不变。

## 验收证据

- [document-reader.ts](../../../packages/cabinet-core/src/verify/document-reader.ts): 实现线性扫描 `extractXmlElements`，准确跳过自闭合标签与属性值内 `>`。
- [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts): 新增 BUG-190 自闭合 XML 标签解析回归测试。
