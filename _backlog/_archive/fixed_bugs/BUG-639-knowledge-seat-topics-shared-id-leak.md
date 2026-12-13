---
status: 已修
severity: P0
opened: 2026-12-13
---

# BUG-639：各席位 `topics/` 在共享 SQLite 索引共用 `id = 'seat-topics'` 且未校验 `abs_path` 导致跨席机密泄露与检索颠簸

> 严重级别：P0（`cabinet-external` / `internal` 席位通过 `kb_search` 命中共用 `seat-topics` 中 `cabinet-sealed` 的机密笔记并被标为 `internal`）｜发现：2026-12-13（E2E 实测）｜状态：已修 ｜ 去向：[2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md](../../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- [`catalog.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts#L430-L450) 为每个席位发现的 `advisors/<seatId>/topics/` 均硬编码同一个集合 ID：`id: 'seat-topics'`（与席位自身知识库 `${seat.id}-knowledge` 不一致）。
- [`index-engine.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts#L469-L555,L588-L608) 使用全局共享的单一 SQLite 库 `kb-index.db`，以 `docKey = "${file.collection.id}:${file.relativePath}"` 作为主键，在 `syncFiles` 中仅比较 `(mtime_ms, size_bytes)` 跳过重建，查询也仅过滤 `c.collection_id IN (...)` 而不校验 `abs_path` 是否落在该席位允许的根目录。
- 运行 `probe-host-coordinators-and-routes.ts`（在真实 `CabinetKnowledgeIndex` 中放置同文件名、同字节长 50B、同时间戳的 `advisors/finance/topics/plan.md` 与 `advisors/research/topics/plan.md`）：
  1. `finance`（`cabinet-sealed` / `confidential`）先检索 `"executive compensation"`；
  2. `research`（`cabinet-external` / `internal`）随后检索 `"executive compensation"`；
  3. 实测 `research` 命中结果：
     ```json
     {
       "col": "seat-topics",
       "cls": "internal",
       "abs": ".../advisors/finance/topics/plan.md",
       "snippet": "L1: Confidential payroll executive compensation bonus\nL2:"
     }
     ```
     `finance` 的保密内容直接泄漏给外联席位且密级标签被改写成 `"internal"`。
- 当不同席位 `topics/` 下文件名或大小不同时，两个席位交替调用 `kb_search` 会反复 `DELETE` 对方全部 `seat-topics` 行并全量重新解析切块，造成性能颠簸。

## 根因（读码确认）

- [`catalog.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts#L436-L438) 将席位私有的 `advisors/<seatId>/topics` 命名为全局不唯一常量 `'seat-topics'`，而不是 `${seat.id}-topics`（且未防止不同席位配置 `knowledge[].id` 碰撞）。
- [`index-engine.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts#L491-L496,L590-L618) 的缓存命中判断缺失 `abs_path` 与集合 `rootPath` 一致性校验，直接返回共享表中同 `collection_id` 行的 `chunk_text` 与 `abs_path`，并用调用方自己的 `col.classification` 覆写响应密级。

## 复现

1. 在 `<cabinetHome>/advisors/finance/topics/plan.md`（`cabinet-sealed` / `confidential`）与 `<cabinetHome>/advisors/research/topics/plan.md`（`cabinet-external` / `internal`）写入相同字节长（50 字节）与相同秒级 `mtime` 的文档。
2. 用 `finance` 的 `resolveSeatKnowledgeCollections(..., true)` 调 `CabinetKnowledgeIndex.search('executive compensation')`，再用 `research` 调同一索引检索 `'executive compensation'`。
3. 观察 `research` 命中 `advisors/finance/topics/plan.md` 内容且返回 `classification: "internal"`（可用 `probe-host-coordinators-and-routes.ts` 直接复现）。

## 修复方案（候选，未选定）

- **方案 A**：在 [`catalog.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts#L437) 将 `topics` 集合 ID 改为 `${seat.id}-topics`（与 `${seat.id}-knowledge` 对称），并在 [`index-engine.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts#L491-L555,L591-L625) 中将 `doc_key` / 缓存命中与查询绑定 `abs_path` 前缀（必须严格位于本次传入 `targetCollections` 对应的 `rootPath` 内，且若 `abs_path !== file.absolutePath` 必强制重索引）。（代价：需 `CABINET_KB_SQLITE_SCHEMA_VERSION` 升版一次重建现有派生索引。）
- **方案 B**：仅修改 `catalog.ts` 为 `${seat.id}-topics`，并禁止显式 `seat.knowledge` 复用与他席相同 `id` 挂载不同目录。（代价：若用户手工在两席 `seat.yaml` 声明同 `id` 不同路径的集合，仍可能撞表，建议仍保留方案 A 的 `abs_path` 校验。）

## 修好定义
- `catalog.ts` 将席位 `topics/` 集合 ID 改为 `${seat.id}-topics`；
- `index-engine.ts` 将 `CABINET_KB_SQLITE_SCHEMA_VERSION` 升至 `3`，在 `kb_docs` / `kb_chunks` 记录 `root_path`，`doc_key` 纳入 `collectionRootHash(rootPath)`，`syncFiles` 校验 `prev.absPath === file.absolutePath`，FTS 与词法回落检索双向核验 `(collection_id, root_path)` 及 `isInsideDir(abs_path, col.rootPath)`；
- `tests/core/knowledge-and-ifc.spec.ts` 验证同文件名/同字节数/同 mtime 在不同席位 `topics/` 及相同自定义 `id` 集合下零跨席泄露。

## 落地结果
- 已在 [`catalog.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts) 与 [`index-engine.ts`](../../../packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts) 落地 `${seat.id}-topics`、SQLite v3 `(collection_id, root_path)`/`abs_path` 双重隔离；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、5/5 typecheck、0 lint、0 dup、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui` 与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
