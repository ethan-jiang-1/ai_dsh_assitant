---
status: 排查中
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-787：知识索引静默截断：单文件 120 chunk / 每集合 300 文件上限无 warning，尾部永远搜不到

> 严重级别：P1（长文档第 120 chunk 之后（约 3,900 行起）永远无法 `kb_search` 命中，readability 却报 ok:true/extractable:true/chunkCount:120 无 warning；>300 文件的集合按文件名排序只索引前 300，`indexedFiles` 静默显示 300）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
