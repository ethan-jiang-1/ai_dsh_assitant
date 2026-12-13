---
status: 排查中
severity: P1
opened: 2026-12-13
---

# BUG-661：知识目录使用 `collections:` 形态 `index.yaml` 时，入库文件写到集合根却无人索引（`kb_search` 永远 0 命中、`trust` 也不棘轮），入库静默变空操作

> 严重级别：P1（静默无操作 + 持久脏文件：用户「收入资料库」得到 200 `applied`，文件确实落盘，但 `kb_search` 永远搜不到，`BUG-645` 的可信度棘轮也不生效）｜发现：2026-12-13（真实 Harness `ingestFileIntoKnowledgeDir` + 真实 `CabinetKnowledgeIndex.search`，`probe-h-extra.ts` H1 / `probe-b-knowledge.ts` B4）｜状态：排查中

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

## 修复方案（候选，未选定）

- **方案 A**：入库前先解析目标目录的 `index.yaml`：若为多集合形态，把文件落到「匹配的 `collections[].path` 子目录」（无法判定则报 400 并提示选择集合），并把 `indexMeta` 的 `trust`/`classification` 棘轮作用到该子集合的 `index.yaml`（或根 `index.yaml` 中对应条目）。（代价：需要把 `discoverKnowledgeDirectory` 的解析结果传进入库层；`targetDir` 参数语义要从「目录」升级为「集合」）
- **方案 B**：入库后显式校验「写入路径是否被任一解析出的集合 root 覆盖」，未被覆盖则回滚并返回 422，明确告诉用户「该目录是多集合容器，请指定子集合」。（代价：多集合目录暂时无法直接入库，但不再产生静默脏文件；实现最小。）

## 修好定义

<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
