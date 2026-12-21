---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-800：readCitedSource 丢弃 omittedCells：xlsx 单元格预算截断后预览既无 `…[+N cells omitted]` 哨兵也不计入 truncated

> 严重级别：P2（`extractDocumentLines` 已报 omittedCells，read_document 有哨兵；readCitedSource 调 formatDocumentLineWindow 时没传 omittedCells → SourceLinkedReader 预览静默少数据）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

合同定向 + e2e：造 80,001 行 × 5 单元格 = 400,005 个 cell 的 xlsx（超 MAX_XLSX_CELLS_PER_DOCUMENT=400,000），对同一 workbook 对拍 extractDocumentText 与 readCitedSource。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe2b.ts
```

## 现象与现场证据

```
extractDocumentText truncated true omittedCells 5 sentinel true
readCitedSource ok true
cited.truncated true sentinel false contentLen 1115 startLine 79940
last 2 lines: ["L80000: 1\t1\t1\t1\t1","L80001: 1\t1\t1\t1\t1"]
```

- `core/verify/reader.ts:280-285` 的 `formatDocumentLineWindow` 调用只传 `budgetExceeded`，没传 `omittedCells`。
- `core/verify/document-reader.ts:494` 注释「must be surfaced, never silently swallowed」；`:626-632` 哨兵实现。
- 相反证据：`document-reader-limits.spec.ts:437-440` 只测 extractDocumentText 的哨兵。

## 根因（读码确认）

- 同一条 xlsx 的 read_document 与 readCitedSource 两种预览，一个有哨兵一个没有（参数漏传）。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round4/verify/probe2b.ts` → `sentinel false` 对照 `extractDocumentText ... sentinel true`。
2. 对同一 xlsx 调 read_document（有哨兵）vs readCitedSource（无哨兵）。

## 修复方案（候选，未选定）

- 方案 A：`reader.ts:280-285` 补传 `omittedCells`（代价：无）。
- 方案 B：把 `formatDocumentLineWindow` 的 omittedCells 改必传参数（代价：改签名）。
