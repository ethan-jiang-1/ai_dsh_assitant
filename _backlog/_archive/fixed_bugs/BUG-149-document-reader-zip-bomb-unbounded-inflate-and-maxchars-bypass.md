---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-149：`extractDocumentText`（`read_document`）存在无上限 ZIP/PDF 解压放大，且单行超长文本完全击穿 `maxChars` 上限

> 严重级别：P1（不可信文档 DoS/OOM 风险与 LLM 上下文撑爆）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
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

## 修复方案（选定：方案 A）

- **方案 A（选定，原推荐）**：在 `readZipEntries` 与 `extractPdfLines` 中对 `inflateRawSync` 显式传入 `{ maxOutputLength }`（单条目上限与单文档累计上限如 20 MB），超限返回可读截断/错误结果；在 [document-reader.ts:255-263](../../packages/cabinet-core/src/verify/document-reader.ts#L255-L263) 中当首行或当前行本身超过剩余 `maxChars` 预算时，按字符预算截断该行并置 `truncated = true`。代价：极长单行需通过截断标记提示模型分段或离线处理。
- **方案 B（未采用，漏掉 PDF FlateDecode 解压路径）**：仅在最终输出层硬截断总字符串至 `maxChars` 并为 ZIP 加 `maxOutputLength`。优点：简单；缺点：若漏掉 PDF `inflateRawSync`（第 180 行），PDF 仍存在 FlateDecode 解压炸弹风险。

## 修好定义

1. 解压预算封顶：ZIP 成员与 PDF FlateDecode 流共用一份单文档 20 MB 预算，单条目另受 20 MB 上限；central directory 声明的解压大小超限时直接跳过该成员，声明值说谎时由 `inflateRawSync({ maxOutputLength })` 兜底，绝不按实际解压大小分配内存。
2. 只解压当前格式真正需要的成员（`word/document.xml`、`ppt/slides/slideN.xml`、`xl/sharedStrings.xml`、`xl/worksheets/sheetN.xml`），媒体等无关成员不再消耗解压预算。
3. 任一行超过剩余字符预算时，按预算裁剪该行后停止，并置 `truncated = true`；返回的 `content` 长度恒不超过 `maxChars`（含换行），不再有首行豁免。
4. 有成员/流因预算被丢弃时，结果必须 `truncated = true`（即使内容为空），不返回部分内容却声称完整。
5. 测试：21 MB 压缩炸弹 `.docx`（声明大小如实、谎报 1 KB 两种）均返回 `totalLines 0` / `content ''` / `truncated true`；11 MB + 11 MB 双 sheet `.xlsx` 只解第一个并 `truncated true`；21 MB PDF FlateDecode 流不产出其中的 `BOMB-EVIDENCE` 文本而小流仍能正常解码；2 MB 单行在 `maxChars: 1000` 下 `content ≤ 1000` 且不含后续行。

## 验收证据

- 代码：`packages/cabinet-core/src/verify/document-reader.ts`
  - 新增 `InflateBudget` / `inflateWithinBudget`（`maxOutputLength` + 累计预算 + `ERR_BUFFER_TOO_LARGE` 判定），`readZipEntries` 与 `extractPdfLines` 全部改走该入口。
  - `readZipEntries` 增加成员名白名单，只对需要解析的 XML 成员解压；central directory 的 uncompressed size 作为廉价预检。
  - `maxChars` 循环改为逐行按剩余预算裁剪，删除 `numbered.length > 0` 的首行豁免；`truncated` 同时吸收解压预算耗尽。
- 测试命令：`node checks/test/run.mjs --lane spec tests/core/document-reader-limits.spec.ts` → `8 executed (8 passed, 0 failed)`。
- 断言内容（`tests/core/document-reader-limits.spec.ts`）：炸弹 `.docx` 声明 21 MB 时 `totalLines 0` / `content ''` / `truncated true`；谎报 1 KB 时同样被 `maxOutputLength` 拦下（旧实现会解出 22,020,100 字符）；11 MB + 11 MB 双 sheet 只得到 `L1: [Sheet 1]` / `L2: 1`；21 MB PDF 流的结果不含 `BOMB-EVIDENCE`，而同构小流仍解出 `SMALL-EVIDENCE`（证明流解析未整体失效）；2 MB 单行在 `maxChars: 1000` 下 `content.length ≤ 1000`、不含 `second line must not be reached`；短行不被误裁剪。
- 类型检查：`pnpm --filter cabinet-core run typecheck` → 通过。
- 旧实现对照探针（scratch，`runtime/tmp/bug149-150-negative-control/probe.ts`）：同一批夹具在 `git HEAD` 旧实现下分别输出 22,020,100 字符、双 sheet `totalLines 4`、PDF 含 `BOMB-EVIDENCE`、单行 2,097,169 字符；修复后对应为 `truncated true` / `totalLines 2` / 不含炸弹文本 / 999 字符。
