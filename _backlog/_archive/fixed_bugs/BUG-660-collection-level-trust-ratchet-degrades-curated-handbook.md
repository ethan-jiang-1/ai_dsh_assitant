---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-660：单篇外源文档入库就把整个知识集合 `trust` 升级为 `external-untrusted`，共享手册/协同规范被整体降级为「不可信外源数据」

> 严重级别：P1（可信度模型粒度缺陷：`shared/knowledge/` 这类预置策展集合只要收进一篇外源文档，全集合（含「协同规范」「交付口径」等主理人口径）都被打上 `external-untrusted`，之后所有读取/检索都会置 `untrustedInput`，与 `confidentialRead` 叠加即触发致命三角硬拒）｜发现：2026-12-13（真实 Harness `resolveProposal` 端到端，`probe-f-host3.ts` F6）｜状态：已修 ｜ 审查：agent — `pnpm lint` + `pnpm dup` + 59 spec 文件 537/537 + `pnpm verify` 17/17 ｜ 去向：implemented（知识层信任粒度与入库接缝）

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

## 修复方案（选定：方案 A —— 文档级 `untrustedFiles`，不动集合级 `trust`）

- `index.yaml` 增加可选 `untrustedFiles: [<index 相对路径>]`；`ResolvedKnowledgeCollection` 增 `untrustedFiles: readonly string[]`（canonical 绝对路径），`discoverKnowledgeDirectory` 解析它。
- 判据只写一处：`fileTrustForCollection(collection, canonicalPath)` —— 集合自身声明 `external-untrusted` 时整集合不可信（向后兼容），否则只有登记进来的那几篇是不可信。
- 消费点改成按文件判：`matchKnowledgeCollectionPath`（`guard` / `isUntrustedReadTarget` 都经它）、`index-engine` 的 `kb_search` 命中（SQLite 与纯 JS 回退两条路径）。
- 入库侧：外源文档只把自己登记进 `untrustedFiles`，**不再改写集合级 `trust`**；登记是单调的（curated 入库永不移除既有条目）。
- 不选方案 B（外源子目录分流）：`path: '.'` 的集合会递归覆盖子目录，要再给 `walkKnowledgeDirectoryTree` 加"跳过嵌套集合根"的规则，迁移成本与外溢风险都更高 —— 见 [知识层信任粒度与入库接缝](../../../notes/implemented/architecture/2026-12-14-knowledge-collection-trust-and-ingest-seams.md)。

## 修好定义

- 预置 `shared/knowledge/index.yaml`（`trust: curated`、内含策展手册）里投一篇外源 `.md` 并确认后：`index.yaml` 仍是 `trust: curated`，`untrustedFiles` 只含该篇；`fileTrustForCollection` 对收藏手册返回 `curated`、对外源笔记返回 `external-untrusted`。
- `kb_search` 命中外源笔记时 `hit.trust === 'external-untrusted'`，命中手册时 `curated`；`matchKnowledgeCollectionPath` 同样按文件返回。
- 显式声明 `trust: external-untrusted` 的整集合语义保留（整集合每篇都不可信）。
- 既有 BUG-645 语义不回退：分类（`classification`）仍在集合/条目层单调上升。

## 修复落地

- 代码：[`catalog.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts) 新增 `resolveUntrustedFiles` / `fileTrustForCollection` 并接入 `matchKnowledgeCollectionPath`；[`index-engine.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts) 两条命中路径改按文件判；[`host-fs-gateway.ts`](../../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts) 改为登记 `untrustedFiles` 而非改写 `trust`；[`types.ts`](../../../packages/dsh-smart-assistant/src/core/types.ts) 扩展集合类型。
- 既有单测同步改正：`tests/host/host-fs-gateway.spec.ts` 与 `tests/host/v6-slice2-growth-coordinator.spec.ts` 中断言"集合级 trust 棘轮"的两处，改为断言"集合保持 curated + 该篇登记 + 按文件判信任"（旧断言编码的正是本卡缺陷）。
- 回归测试：`tests/host/knowledge-ingest-seams.spec.ts`（660 段 2 条）。
- 证据（2026-12-14）：该 spec 9/9；core+host+client 537/537；`pnpm verify` 17/17。
