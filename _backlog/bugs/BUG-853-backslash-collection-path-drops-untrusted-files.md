---
status: 排查中
severity: P1
opened: 2026-12-22
source: audit
---

# BUG-853：index.yaml 用反斜杠拼写集合路径时 ingest 丢失 `untrustedFiles` 登记：不可信文档变 curated

> 严重级别：P1（`market\docs` 被 discovery 归一成合法路径，ingest 的 trustRoot 却用原样反斜杠 → untrustedFiles 写成 `../...` 被丢弃 → 不可信文档按 curated 检索）｜发现：2026-12-22（Round-5 对抗审计）｜状态：排查中

## 抓法

Round-5 表示变体探针：用单反斜杠拼写 `index.yaml` 的 collection `path`，走 `ingestFileIntoKnowledgeDir` 的 `indexMeta.trust='external-untrusted'` 入库，再读 discovery 的 `untrustedFiles` 与 `fileTrustForCollection`。

```
node --import tsx/esm runtime/tmp/scratch/round5/knowledge/probe-backslash-collection-trust.ts
```

## 现象与现场证据

```
before collection roots: [ '…/cabinet/shared/knowledge/market/docs' ]
ingest target: …/market/docs/report-ext-deliverable-report-58c413.md
    untrustedFiles:
      - ../market/docs/report-ext-deliverable-report-58c413.md
after untrustedFiles: []
fileTrustForCollection(written): curated
```

- 源码：`packages/dsh-smart-assistant/src/host/host-fs-gateway.ts:548` 读原始 `itemPath`，`:553` 用 `resolve(indexDir, itemPath)` 得 `trustRoot`；discovery 侧已由 `normalizeSafeRelativeSubpath`（`catalog.ts:90-100`, `:140`）把 `\` 归一成 `/`，两边对不上。`:561` 的 `relative(trustRoot, targetAbsPath)` 得到 `../market/docs/...`，`resolveUntrustedFiles`（`catalog.ts:693-694`）因 `..` 段拒收。
- 合同：`docs/contracts/security.md:13`「可信度按文档判定（集合级 `trust: external-untrusted` 或该文档登记在 `index.yaml` 的 `untrustedFiles` 中即不可信）」「ingest 对既有 index.yaml 实施 classification 与 trust 双单调上升棘轮（永不降级或洗白）」。

## 根因（读码确认）

ingest 侧没有对 `itemRec.path` 使用 discovery 的同一个 `normalizeSafeRelativeSubpath`；POSIX 上 `resolve(indexDir, 'market\\docs')` 是字面反斜杠目录，trustRoot 计算错位，导致 untrustedFiles 写成越界相对路径并在重新发现时被丢弃。

## 复现

1. `<dataDir>/shared/knowledge/index.yaml` 写 `collections: [{id: mkt, title: ..., path: 'market\docs'（单反斜杠）, classification: internal, trust: curated}]`；建 `market/docs/report.md`。
2. `ingestFileIntoKnowledgeDir({sourceCanonicalPath, targetDir: <kb>/market/docs, indexDir: <kb>, indexEntryId:'mkt', fileName, indexMeta:{..., trust:'external-untrusted'}})`。
3. 读 index 得 `untrustedFiles: ['../market/docs/…']`；`resolveSeatKnowledgeCollections` 回来 `untrustedFiles: []`，`fileTrustForCollection(col, writtenPath) === 'curated'`。

## 修复方案（候选，未选定）

- 方案 A：ingest 循环先 `normalizeSafeRelativeSubpath(rawItemPath)`，再用于 `owns` 判定与 `trustRoot`；归一失败则跳过（fail-closed）。代价：小改，与 discovery 对齐。
- 方案 B：`trustRoot` 直接取发现阶段的 `rootPath` 或 `targetDir`（调用方已用 `resolveKnowledgeIngestTarget` 解析），不再重新解析路径拼写。代价：index 声明与 targetDir 不一致的坏状态不再被察觉。
- 方案 C：`parseKnowledgeIndexCollections` 拒绝反斜杠拼写。代价：丢失 Windows 写法兼容。
