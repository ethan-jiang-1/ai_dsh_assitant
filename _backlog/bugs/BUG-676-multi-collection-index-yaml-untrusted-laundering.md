---
status: 排查中
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-676：多集合 index.yaml 写入根级 untrustedFiles 而读取条目级字段，外部资料全部被洗白为 curated

> 严重级别：P0（外部不可信知识源全量丢失隔离标记与提示词防护）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

合同定向探索：用 tsx 临时脚本构建多集合（`collections:`）`index.yaml`，调用 `ingestFileIntoKnowledgeDir` 入库 `external-untrusted` 文件后再调 `discoverKnowledgeDirectory` / `fileTrustForCollection`，实跑观察到被洗白为 `curated`。

## 现象与现场证据
- 读码检查 [host-fs-gateway.ts](../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L539-L543) 与 [catalog.ts](../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts#L272-L567)。
- 实跑 PoC（`PoC2`）：向多集合（`collections:` 形态）知识目录入库 `trust: "external-untrusted"` 文件后，`ingestFileIntoKnowledgeDir` 将条目写入顶层 `doc.untrustedFiles`，而 `discoverKnowledgeDirectory` 仅读取条目级 `item.untrustedFiles`（且相对路径基址混用），最终返回 `col.untrustedFiles = []`，`fileTrustForCollection` 返回 `"curated"`。

## 根因（读码确认）
- 写入侧与读取侧在多集合 `index.yaml` schema 上对 `untrustedFiles` 落点（顶层 vs `collections[i]` 条目内）与相对路径基准目录不一致。

## 复现
1. 创建含 `collections: [{ id: "market", path: "market", classification: "internal", trust: "curated" }]` 的 `index.yaml`。
2. 调用 `ingestFileIntoKnowledgeDir(..., { indexEntryId: "market", indexMeta: { ..., trust: "external-untrusted" } })`。
3. 调用 `discoverKnowledgeDirectory` 与 `fileTrustForCollection`，观察返回 `untrustedFiles: []` 与 `"curated"`。

## 修复方案（候选，未选定）
- 方案 A：多集合形态下 `ingestFileIntoKnowledgeDir` 将 `untrustedFiles` 写入对应 `collections[i].untrustedFiles`（相对该子集合目录），`discoverKnowledgeDirectory` 以子集合根解析并兼容迁移顶层历史 `doc.untrustedFiles`（代价：需补齐多集合写入迁移单测）。
- 方案 B：禁止混合 trust 写入同一集合，要求外部资料强制落入独立 `trust: "external-untrusted"` 集合（代价：改变现有单集合增量入库交互）。
