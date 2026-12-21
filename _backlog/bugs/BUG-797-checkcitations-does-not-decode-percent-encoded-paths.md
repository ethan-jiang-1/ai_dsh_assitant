---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-797：checkCitations 不 decode `%20` 路径：合法 markdown 编码引用被判 missing-local-file（readCitedSource 却能读）

> 严重级别：P2（README 的 `[Q3 预算](sources/Q3%20Budget.csv)` 被 verify_deliverable 报 `citation ... invalid (missing-local-file)`；同一引用在 SourceLinkedReader 里能打开）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

合同定向 / 差分：`checkCitations` 直接 `join(workspace, locator.filePath)` 不解码，而 `readCitedSource` 与 `links.ts` 的 safeDecode 都解；用带空格文件名的两种写法直调。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe10.ts
```

## 现象与现场证据

```
checkCitations "sources/Q3 Budget.csv" => []
checkCitations "sources/Q3%20Budget.csv" => ["missing-local-file"]
checkCitations "sources/Q3%20Budget.csv:L2" => ["missing-local-file"]
  readCitedSource => true
```

- `core/verify/citations.ts:161-172`：`join(workspace, locator.filePath)` 原样；`core/verify/reader.ts:247-250` 会 decode；`core/verify/links.ts:43-45,61` 用 safeDecode。
- 相反证据：`verify-reader.spec.ts` 专门测了 `readCitedSource('sources/Q3%20Budget%20(...).csv:L2')` 成功；citations gate 测试没带 %20。

## 根因（读码确认）

- 三个 gate 各写一份 decode：checkCitations 漏了，导致同一文件三种表示判定不一致（能看不能核）。

## 复现

1. 建 `sources/Q3 Budget.csv`。
2. `pnpm exec tsx runtime/tmp/scratch/round4/verify/probe10.ts` → 编码路径 `missing-local-file`，readCitedSource 却能读。
3. README 的 `## 证据` 下写 `- [Q3 预算](sources/Q3%20Budget.csv)` 后 verify_deliverable 报 invalid。

## 修复方案（候选，未选定）

- 方案 A：`checkCitations` join 前 `safeDecode`（try/catch 保留字面量）（代价：小，注意 V10 的字面 % 文件名）。
- 方案 B：统一 `decodeCitationPath` 供 citations/reader/links 三处共用（代价：改动面稍大）。
