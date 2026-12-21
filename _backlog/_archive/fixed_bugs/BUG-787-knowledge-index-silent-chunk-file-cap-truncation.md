---
status: 已修
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-787：知识索引静默截断：单文件 120 chunk / 每集合 300 文件上限无 warning，尾部永远搜不到

> 严重级别：P1（长文档第 120 chunk 之后（约 3,900 行起）永远无法 `kb_search` 命中，readability 却报 ok:true/extractable:true/chunkCount:120 无 warning；>300 文件的集合按文件名排序只索引前 300，`indexedFiles` 静默显示 300）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r3-knowledge-core.spec.ts + tests/host/round4-r3-knowledge-ingest.spec.ts 32/32 绿（修前 26 红） ｜ 去向：none

## 抓法

合同定向 + fuzz：造 9002 行 md（尾部唯一 token）与 305 文件集合，跑 readability / chunkDocumentLines / search。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-chunk-cap.ts
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-file-cap.ts
```

## 现象与现场证据

```
inspect: {"ok":true,"extractable":true,"lineCount":9002,"chunkCount":120}
chunkDocumentLines: {"chunks":120,"toc":1,"lastLineEnd":3904,"totalLines":9002}
head hits: 8 tail hits: 0
search last doc (304) hits: 0 indexedFiles: 300
```

- `index-engine.ts:61-65`：`MAX_FILES_PER_COLLECTION = 300`、`MAX_CHUNKS_PER_FILE = 120`。
- `index-engine.ts:192-197`：`flush` 在 `chunks.length >= MAX_CHUNKS_PER_FILE` 时清空 buf 并 return，后续不再入 chunk；`:115-135` 的 `shouldStop: () => files.length >= 300`。
- `:294-305` 的 readability 不报 chunk cap；`:631-743` 的 search 无 truncated 字段。
- 相反证据：`v6-slice1-foundations.spec.ts` 的 BUG-443 用 1,200 行（~30 chunk）验证「超过 64KB/1000 行仍能索引」，没碰到 120 上限。

## 根因（读码确认）

- 两个硬上限只静默丢弃，没有 `truncated` / warning 信号；`chunkCount`/`indexedFiles` 报的是截断后的数，像全量。

## 复现

1. 写 9002 行 md，最后一行放唯一 token。
2. `inspectKnowledgeDocumentReadability(doc)` → `{ok:true, extractable:true, chunkCount:120}` 无 warning；`chunkDocumentLines(...).lastLineEnd === 3904`。
3. 建索引后搜尾部 token → 0 hits。
4. 305 个 `doc-000.md`..`doc-304.md` → 搜 `UNIQUE_TOKEN_304` 0 hits，`indexedFiles: 300`。

## 修复方案（候选，未选定）

- 方案 A：取消 chunk 上限，靠 `extractDocumentLines` 的 20MB 预算兜底（代价：大文档耗时/DB 体积）。
- 方案 B：保留上限但显式标记 `chunkTruncated` / `skippedFiles`，透传到 readability 与 search 文本（代价：只告知不修复）。
- 方案 C：改成按总字符预算并标记超出（代价：重标定预算、改既有断言）。

## 修好定义

- **值域**：去掉单文件 120 chunk 与每集合 300 文件的静默硬上限：9002 行文档产生全部 chunk（尾部 token 可 `kb_search` 命中），305 文件集合 `indexedFiles === 305` 且最后一个文件可命中。`it('BUG-787 value: documents past the old 120-chunk cap are fully chunked and the tail is searchable')`、`it('BUG-787 value: collections past the old 300-file cap are fully indexed (no silent file drop)')`。
- **表示**：`inspectKnowledgeDocumentReadability().chunkCount` 与 `chunkDocumentLines().chunks.length` 一致（不再把截断后的数字当全量）。`it('BUG-787 representation: readability chunkCount matches chunks returned for an oversized document')`。
- **时序**：文档改短后下一次 search 按新内容重建，chunk 数随内容回落，旧尾部命中消失。`it('BUG-787 timing: shrinking a previously oversized document reindexes to its new chunk count')`。
- **相反证据**：`tests/core/v6-slice1-foundations.spec.ts`「BUG-443…」继续绿；`extractDocumentLines` 的 20MB 预算与 readability warning 保留。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts`：删除 `MAX_CHUNKS_PER_FILE = 120` 的 `flush` 丢弃分支与 `MAX_FILES_PER_COLLECTION = 300` 的 `shouldStop`；`chunkDocumentLines` 产出全文 chunk，`collectFilesForCollection` 走完整个（maxDepth 6）目录；`extractDocumentLines` 20MB 预算与 warning 保留。
- **回归**：`tests/core/round4-r3-knowledge-core.spec.ts`：`BUG-787 value`（chunk、file 两条）+ `representation` + `timing`（4 条）。修前红（chunkCount 120 / lastLineEnd 3904 / tail 0 hit；indexedFiles 300 / doc-304 0 hit）→ 修后绿（chunkCount 280、lastLineEnd 9002、tail 1 hit；indexedFiles 305）。相邻：`v6-slice1-foundations` 5/5、core 78/78。
- **残余风险**：集合文件数/单文档 chunk 数不再设硬上限，超大集合只受 walk maxDepth=6 与单文件 20MB 提取预算约束，极端输入下索引时间/DB 体积上升。
