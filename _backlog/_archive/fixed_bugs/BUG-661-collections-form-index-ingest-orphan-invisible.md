---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-661：知识目录使用 `collections:` 形态 `index.yaml` 时，入库文件写到集合根却无人索引（`kb_search` 永远 0 命中、`trust` 也不棘轮），入库静默变空操作

> 严重级别：P1（静默无操作 + 持久脏文件：用户「收入资料库」得到 200 `applied`，文件确实落盘，但 `kb_search` 永远搜不到，`BUG-645` 的可信度棘轮也不生效）｜发现：2026-12-13（真实 Harness `ingestFileIntoKnowledgeDir` + 真实 `CabinetKnowledgeIndex.search`，`probe-h-extra.ts` H1 / `probe-b-knowledge.ts` B4）｜状态：已修 ｜ 审查：agent — `pnpm lint` + `pnpm dup` + 59 spec 文件 537/537 + `pnpm verify` 17/17 ｜ 去向：implemented（知识层信任粒度与入库接缝）

## 现象与现场证据

- 运行 `runtime/tmp/scratch/e2e-round3/probe-h-extra.ts` 的 `H1` 段：`shared/knowledge/index.yaml` 使用多集合形态

  ```yaml
  collections:
    - id: handbook-sub
      title: Handbook Sub
      path: sub
      classification: internal
      trust: curated
  ```

  然后 `ingestFileIntoKnowledgeDir({ targetDir: '<cabinetHome>/shared/knowledge', fileName: 'collections-form.md', indexMeta: { ... trust: 'external-untrusted' } })`：

  ```json
  "H1": {
    "fileOnDisk": true,
    "collections": [ { "id": "handbook-sub", "root": "<cabinetHome>/shared/knowledge/sub" } ],
    "hits": [],
    "indexYaml": "collections:\n  - id: handbook-sub\n ... trust: curated\n",
    "orphanInvisible": true
  }
  ```

  即：文件已写到 `<cabinetHome>/shared/knowledge/collections-form.md`，但 `resolveSeatKnowledgeCollections` 只解析出 `root = .../sub` 这个集合；`CabinetKnowledgeIndex.search('NEW_UNIQUE_TOKEN_ORPHAN_CHECK')` 命中为空；`index.yaml` 的 `trust` 仍是 `curated`（棘轮未生效）。

- 运行 `probe-b-knowledge.ts` 的 `B4` 段得到同向证据：`collections-subdir` 用例入库后 `index.yaml` 的 `trust` 保持 `curated`（另两个形态 `single` / `collections-dot` 正常升级为 `external-untrusted`）。

## 根因（读码确认）

- [`catalog.ts`](../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts#L256-L289) 的 `discoverKnowledgeDirectory` 在多集合形态下**只为 `collections[].path` 指向的子目录生成集合**，集合根目录本身不再是一个集合；因此写在根目录下的文档不属于任何集合，`collectFilesForCollection` 永远不会遍历到它。
- [`host-fs-gateway.ts`](../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L369-L376) 的入库目标固定为 `join(input.targetDir, safeBase)`（`targetDir` 就是集合根目录），既不检查该目录的 `index.yaml` 形态，也不把文件落到某个 `collections[].path` 子目录里。
- 同一函数 [`host-fs-gateway.ts`](../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L405-L445) 的 `ratchetEntry` 在多集合形态下只对 `path === '.'` 的条目生效，根目录没有对应条目 → 棘轮静默跳过。
- 调用方 [`growth-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L800-L830)（知识提案 confirm）与 `ingestKnowledgeFile` 都按 `targetScope` 拼出「集合根目录」作为 `targetDir`，无法感知多集合形态。

## 复现

1. 在 `<cabinetHome>/shared/knowledge/` 放一个多集合 `index.yaml`（如上，`collections: [{ id, title, path: sub }]`），并建 `sub/existing.md`。
2. 经 `/api/cabinet.growth` `ingest-inbox`（或 `ingest_knowledge` 工具）把这个目录当作目标，入库一篇新的 `.md`。
3. 观察：HTTP 200 / `status: applied`、`writtenRelPath: "shared/knowledge/<name>.md"`；`kb_search` 搜该文档唯一 token 命中 0；`index.yaml` 的 `trust` 未升级。
4. 或跑 `pnpm exec tsx runtime/tmp/scratch/e2e-round3/probe-h-extra.ts`（H1 段）。

## 修复方案（选定：方案 A —— 入库前解析 `index.yaml` 形态并落到真实集合）

- 新增 [`resolveKnowledgeIngestTarget`](../../../packages/dsh-smart-assistant/src/core/knowledge/ingest-target.ts)：读目标目录的 `index.yaml`，
  - 单集合形态 → 写集合根（`layout: 'single'`）；
  - `collections:` 形态 → 优先 `path: '.'` 条目；无 `.` 条目但只有一个子集合 → 落到该子目录；**多个子集合且无根条目 → 返回 400 并列出候选 id**，不再写孤儿文件；
  - 显式 `collectionId`（HTTP body / 工具参数）优先，未知 id 也回 400 并给候选。
- 入库层接收 `indexDir`（容器目录，`index.yaml` 所在处）与 `indexEntryId`（归属条目），棘轮与 `untrustedFiles` 都作用到该条目/该登记表，因此写进去的文件**一定**被某个集合遍历到。
- `resolveProposal` 的知识 confirm 分支在确认时**重新解析**一次目标（容器形态可能在提案创建后变化），提案记录 `targetCollectionId` 供 UI 与二次确认使用。
- 不选方案 B（入库后校验+422 回滚）：它只把静默失败换成显式失败，多集合目录仍无法入库；而 A 的成本与 B 相当（都要把解析结果传进入库层）。

## 修好定义

- `collections:` 容器（两个子集合、无根条目）在无 `collectionId` 时 `resolveKnowledgeIngestTarget` 返回 `ok:false` 且 `candidates` 列出两个 id；带 `collectionId: 'handbook'` 时返回 `dir = <container>/handbook`。
- 该容器下入库的文件路径以 `<container>/handbook/` 开头，且 `resolveSeatKnowledgeCollections` 解析出的 `handbook` 集合 `docCount > 0`、`matchKnowledgeCollectionPath` 命中 —— 即 `kb_search` 不再 0 命中。
- 单集合形态与"只有一个子集合"形态仍可无参入库（不制造新摩擦）。

## 修复落地

- 代码：[`ingest-target.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/ingest-target.ts) 新增解析接缝；[`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts) 的 `ingestKnowledgeFile` 与知识 confirm 分支都改为先解析再写；[`growth-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts) 透传可选 `collectionId`（`ingest-deliverable` / `ingest-inbox` 两条控制面路径）。
- 回归测试：`tests/host/knowledge-ingest-seams.spec.ts`（661 段 2 条）。
- 证据（2026-12-14）：该 spec 9/9；core+host+client 537/537；`pnpm verify` 17/17。
- 残余取舍：多集合容器现在**要求**显式选集合（HTTP 400 + 候选列表）；这是把静默空操作换成一次明确选择，代价是 UI 侧少了"默认随便塞一个"的便利。
