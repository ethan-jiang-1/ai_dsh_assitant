---
status: 排查中
severity: P1
opened: 2026-12-02
---

# BUG-149：`extractDocumentText`（`read_document`）存在无上限 ZIP/PDF 解压放大，且单行超长文本完全击穿 `maxChars` 上限

> 严重级别：P1（不可信文档 DoS/OOM 风险与 LLM 上下文撑爆）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：排查中

`read_document` 是 `cabinet-external` 与 `cabinet-sealed` 均挂载的只读文档提取工具，常用于读取外部投递到 `inbox/` 的不可信 `.docx`/`.xlsx`/`.pptx`/`.pdf`/`.json` 文件。实测表明 `extractDocumentText` 对 ZIP 成员与 PDF FlateDecode 流执行无上限解压（61 KB `.docx` 直接放大 1,026 倍至 62.9 MB、进程 RSS 暴涨 179.9 MB），同时任意单行超长文本完全绕过 `maxChars` 硬上限且 `truncated` 误报 `false`。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-03-document-reader.ts` 实测输出：

1. **ZIP 炸弹无上限解压**：
   - 输入 61,346 字节（61 KB，远低于 15 MB 文件大小门槛）的 `.docx`，调用 `extractDocumentText(zipBombPath, { maxChars: 1000 })`；
   - 实际输出：`{ compressedFileBytes: 61346, uncompressedPayloadBytes: 62914624, amplificationRatio: 1026, returnedContentLength: 62914564, maxCharsRequested: 1000, rssDeltaMB: 179.9 }`。
   - 若外部文件为 1 MB 高压缩比零流，将解压 1 GB+ 直接令整个 DSH 宿主进程 OOM 崩溃。
2. **合法单行压缩文件击穿 `maxChars` 上限**：
   - 输入 2 MB 单行 `minified.json`，调用 `extractDocumentText(giantJson, { maxChars: 1000 })`；
   - 实际输出：`{ ok: true, totalLines: 1, truncated: false, returnedContentLength: 2000015, maxCharsRequested: 1000 }`。

## 根因（读码确认）

1. [document-reader.ts:80](../../packages/cabinet-core/src/verify/document-reader.ts#L80) 与 [document-reader.ts:180](../../packages/cabinet-core/src/verify/document-reader.ts#L180)：`inflateRawSync(slice)` 未设置 `maxOutputLength`，也未校验 ZIP central directory 声明的解压大小或累计单文档总解压字节上限。
2. [document-reader.ts:255-263](../../packages/cabinet-core/src/verify/document-reader.ts#L255-L263)：截断条件 `if (chars + formatted.length + 1 > maxChars && numbered.length > 0)` 因 `numbered.length > 0` 强制放行首行无论多长，导致单行内容彻底绕过 `maxChars`（默认 24,000 / 硬限 64,000）且 `truncated` 保持 `false`。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-03-document-reader.ts`。
2. 观察第 3 节输出：61 KB `.docx` 解压出 62.9 MB、进程 RSS 上涨 ~180 MB 且返回 `62,914,564` 字符。
3. 观察第 4 节输出：2 MB 单行 `minified.json` 在 `maxChars: 1000` 下返回 `2,000,015` 字符且 `truncated: false`。

## 修复方案（候选，未选定）

- **方案 A（推荐）**：在 `readZipEntries` 与 `extractPdfLines` 中对 `inflateRawSync` 显式传入 `{ maxOutputLength }`（单条目上限与单文档累计上限如 20 MB），超限返回可读截断/错误结果；在 [document-reader.ts:255-263](../../packages/cabinet-core/src/verify/document-reader.ts#L255-L263) 中当首行或当前行本身超过剩余 `maxChars` 预算时，按字符预算截断该行并置 `truncated = true`。代价：极长单行需通过截断标记提示模型分段或离线处理。
- **方案 B**：仅在最终输出层硬截断总字符串至 `maxChars` 并为 ZIP 加 `maxOutputLength`。优点：简单；缺点：若漏掉 PDF `inflateRawSync`（第 180 行），PDF 仍存在 FlateDecode 解压炸弹风险。
