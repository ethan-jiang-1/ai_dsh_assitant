---
status: 排查中
severity: P1
opened: 2026-12-13
---

# BUG-660：单篇外源文档入库就把整个知识集合 `trust` 升级为 `external-untrusted`，共享手册/协同规范被整体降级为「不可信外源数据」

> 严重级别：P1（可信度模型粒度缺陷：`shared/knowledge/` 这类预置策展集合只要收进一篇外源文档，全集合（含「协同规范」「交付口径」等主理人口径）都被打上 `external-untrusted`，之后所有读取/检索都会置 `untrustedInput`，与 `confidentialRead` 叠加即触发致命三角硬拒）｜发现：2026-12-13（真实 Harness `resolveProposal` 端到端，`probe-f-host3.ts` F6）｜状态：排查中

## 现象与现场证据

- 运行 `runtime/tmp/scratch/e2e-round3/probe-f-host3.ts` 的 `F6` 段：在默认蓝图的 `shared/knowledge/`（预置 `index.yaml`：`id: cabinet-handbook`、`trust: curated`、内含「协同规范」文档）里，经受污染会话投递一篇 `inbox/untrusted-note.md`，proposal 确认后：

  ```json
  "F6": {
    "ingest": { "status": "pending" },
    "confirmOk": true,
    "indexYaml": "id: cabinet-handbook\ntitle: 协同规范\nclassification: internal\ntrust: external-untrusted\n",
    "collectionsTrust": [
      { "id": "cabinet-handbook", "trust": "external-untrusted", "classification": "internal" }
    ]
  }
  ```

  即**整个集合**的 `trust` 被就地改写；`resolveSeatKnowledgeCollections` 对该集合内**所有**文档（包括打包自带的策展手册）都返回 `trust: external-untrusted`。

- 后果链条（读码可确认）：`matchKnowledgeCollectionPath` 以集合粒度返回 `trust` → `guard.ts` / 知识读取路径据集合 `trust` 决定是否置 `untrustedInput` 并包裹 `<untrusted_external_data>`。因此一篇外源笔记让**主理人自己的协同规范**变成「不可信外源数据」；随后同会话若读过机密文件（`confidentialRead`），即构成致命三角：所有外联工具被 `checkHardGuardSync` 同步硬拒直到新开会话。

- 对照：`BUG-645` 修复前的行为是「外源文档被洗白成 curated」；修复后走向另一个极端「整集合被标记为不可信」，两种都不是按文档粒度的真实可信度。

## 根因（读码确认）

- 可信度模型只有**集合级** `trust`（[`types.ts`](../../packages/dsh-smart-assistant/src/core/types.ts#L209-L223) 的 `ResolvedKnowledgeCollection.trust`），没有文档级/子目录级通道（[`catalog.ts`](../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts#L34-L47) 的 `COLLECTION_KEYS` 亦无 `untrustedFiles` 类字段）。
- [`host-fs-gateway.ts`](../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L405-L445) 的 `ratchetEntry` 在既有 `index.yaml` 上做「单调升级」：命中根条目（单文档形态或 `collections[].path === '.'`）就把 `trust` 从 `curated` 改写为 `external-untrusted`，没有「把外源文档分流到独立子集合/子目录」的分支。
- 于是 `shared/knowledge/` 这个同时承载「策展手册」与「临时外源资料」的单一目录，成为粒度冲突的必然受害者。

## 复现

1. 用默认蓝图初始化（`<cabinetHome>/shared/knowledge/index.yaml` 为 `trust: curated` 的 `cabinet-handbook`，内含若干策展手册文档）。
2. 在受污染（`untrustedInput`）会话里调用 `ingest_knowledge`（或 HTTP `ingest-inbox`）把一篇外源 `.md` 存入 `shared`，得到 `pending` 提案；确认该提案。
3. 读取 `<cabinetHome>/shared/knowledge/index.yaml`：`trust: external-untrusted`；`resolveSeatKnowledgeCollections` 返回 `cabinet-handbook.trust === 'external-untrusted'`。
4. 之后任何席位 `kb_search` 该集合都会命中「外源」形态（可用 `probe-f-host3.ts` F6 一次性复现）。

## 修复方案（候选，未选定）

- **方案 A**：给知识集合增加**文档级可信度**：`index.yaml` 支持 `untrustedFiles: [<相对路径>]`（或复用 `classification` 的 per-file 声明），`discoverKnowledgeDirectory` 在 `ResolvedKnowledgeCollection` 之外返回 `untrustedPaths` 集合，`matchKnowledgeCollectionPath` 与 `kb_search` 命中时按文件判定 `trust`；`ingestFileIntoKnowledgeDir` 只登记新文件的不可信名单，不再改写集合级 `trust`。（代价：`ResolvedKnowledgeCollection` / `KnowledgeSearchHit` / guard 判定三处签名与消费点要改，约 6 个文件；需要 schema 升版。）
- **方案 B**：入库时把 `external-untrusted` 文档强制分流到 `<collectionRoot>/external/`（独立子目录 + 独立 `index.yaml`，`trust: external-untrusted`），主集合保持 `curated`；检索端按集合粒度置污点。（代价：目录结构变化；`BUG-645` 卡里的方案 B 已记录过同向取舍，需要迁移已有目录。）

## 修好定义

<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
