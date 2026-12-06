---
status: 已修
severity: P1
opened: 2026-12-06
---

# BUG-443：`index-engine` 词频（TF）因 `Set` 去重归零，且调截断版 `extractDocumentText` 致长文档 64KB 后静默漏索引

> 严重级别：P1（知识库 FTS5 BM25 排序退化与长文档后半段静默漏检）｜发现：2026-12-06（V6 能力增长源码审计）｜状态：已修（随 [V6 收口卡](../../issues/261206-v6-conversational-capability-growth.md) Slice 1 落地）｜审查：agent — `pnpm check` (481/481) + `tests/core/v6-slice1-foundations.spec.ts` 全绿 ｜ 去向：none

## 现象与现场证据
- **FTS5 词频（TF）完全丢失**：读码核验 [`packages/cabinet-core/src/knowledge/index-engine.ts`](../../../packages/cabinet-core/src/knowledge/index-engine.ts) 第 111–113 行，`toFtsTokens(text)` 直接调用 `tokenizeLexical(text).join(' ')`；而 [`packages/cabinet-core/src/brain/recall.ts`](../../../packages/cabinet-core/src/brain/recall.ts) 第 37 行的 `tokenizeLexical` 使用 `new Set<string>()` 去重。导致整篇文档写入 `kb_docs_fts` 时每个词至多出现 1 次，BM25 词频权重失效。
- **长文档 64KB / 1,000 行后静默漏索引**：`index-engine.ts` 第 35–36 行期望索引 `MAX_LINES_PER_FILE = 1_500` / `MAX_CHARS_PER_FILE = 120_000`，却调用了带预览硬钳位（`1,000 行 / 64,000 字符`）的 `extractDocumentText`（[`packages/cabinet-core/src/verify/document-reader.ts`](../../../packages/cabinet-core/src/verify/document-reader.ts) 第 538–539 行）；而同文件第 450 行其实已经导出了不截断预览窗口的 `extractDocumentLines(canonicalPath)`。

## 根因（读码确认）
1. 复用了面向短记忆去重召回的 `tokenizeLexical`（返回唯一词集合）来构造 FTS5 倒排文档流；
2. 索引器调用了面向 `read_document` 单次展示窗口的 `extractDocumentText`，而非全量行提取原语 `extractDocumentLines`。

## 复现
1. 在测试知识集合放入两篇等长文档：文档 A 出现 20 次「现金流」，文档 B 仅在脚注出现 1 次「现金流」，调用 `CabinetKnowledgeIndex.search({ query: '现金流' })`，可见 `toFtsTokens` 对两篇文档均只写入 1 个 `"现金"` / `"金流"` token，BM25 无法按词频区分相关度。
2. 放入一篇 1,200 行（约 80 KB）的 Markdown/DOCX 制度文档，在第 1,150 行写入唯一关键词 `ALPHA-CLAUSE-99`，调用 `search({ query: 'ALPHA-CLAUSE-99' })`，返回空结果。

## 修复方案（已选定：方案 A）
- **方案 A（已选定：保留重复词流 + 改调 `extractDocumentLines` 升级章节分块与 0-Token L1 骨架）**：新增不经 `Set` 去重的 `tokenizeLexicalStream` 供 FTS5 索引（保留 query 端去重），`index-engine.ts` 改调 `extractDocumentLines` 并按标题/段落边界分块建索引、提取 0-Token L1 章节路径与结构骨架（升 `CABINET_KB_SQLITE_SCHEMA_VERSION = 2` 自动重建派生库），同时在文档不可提取（如扫描 PDF）时显式回报 `extractable: false`。
  - 代价：需升级 SQLite schema 版本号并同步更新纯 JS 回落与差分单测，但彻底解决长文档多段命中、BM25 词频排序与 L1 上下文定位。
- **方案 B（否决）**：仅改 `toFtsTokens` 保留重复词 + 改调 `extractDocumentLines` 保持整文件 1 行。
  - 代价：单篇长文档仍只返回 1 个 4 行片段，进入 V6 仍须二次返工。

## 修好定义
1. 等长双文档词频测试中，高频命中文档的 BM25 分数严格高于低频文档（SQLite FTS5 与纯 JS 回落结果排序一致）；
2. 超过 1,000 行 / 64 KB 的长文档后半段章节可被精准检索命中并返回所在章节标题路径与精确行号；
3. 不可提取文本的扫描 PDF 返回明确不可索引标记而非静默吞入；`CABINET_KB_SQLITE_SCHEMA_VERSION` 升级可自动无损重建旧派生库，通过 `pnpm check`（`去向：none`）。

## 修复记录
- `recall.ts` 导出保留重复词的 `tokenizeLexicalStream`；`index-engine.ts` 升级为 schema v2（`kb_chunks` + `kb_chunks_fts` + `toc_json`）、改调 `extractDocumentLines` 做章节分块与 0-Token L1 骨架、导出 `inspectKnowledgeDocumentReadability` 诚实标记扫描 PDF，并同步增强纯 JS 回落为 TF 加权分块排序。
- `tests/core/v6-slice1-foundations.spec.ts` 与 `pnpm check`（481/481）全绿。
