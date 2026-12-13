---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-645：`ingestFileIntoKnowledgeDir` 合入 `external-untrusted` 文档到已有 `index.yaml` 目录时不升级 `trust`（可信度洗白）

> 严重级别：P1（外源不可信文档合入 `shared/knowledge/` 后被永久标为 `trust: curated`，绕过未授信提示与隔离污点）｜发现：2026-12-13（E2E 实测）｜状态：已修 ｜ 去向：[2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md](../../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- [`host-fs-gateway.ts`](../../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L359-L390) 中 `ingestFileIntoKnowledgeDir` 当目标目录已存在 `index.yaml` 时：
  - 第 379-389 行仅检查 `classification`（单调上升到 `confidential`），却**完全没有升级 `trust`**（`curated` -> `external-untrusted`）。
- 且默认 `executive-cabinet` 蓝图在 `<cabinetHome>/shared/knowledge/index.yaml` 预置了 `id: cabinet-handbook`、`trust: curated`。
- 运行 `probe-host-coordinators-and-routes.ts` 实测（将外源受污染会话产出的 `untrusted.md` 传入 `trust: 'external-untrusted'` 合入 `shared/knowledge/`）：
  - 入库后读取 `<cabinetHome>/shared/knowledge/index.yaml`：
    ```yaml
    id: cabinet-handbook
    title: 协同规范
    description: 交付物与证据口径规范。
    classification: internal
    trust: curated
    ```
  - 后续 `resolveSeatKnowledgeCollections` 与 `kb_search` 对该集合内所有文档（含新入库的 `untrusted.md`）均以 `trust: 'curated'` 返回，不再触发 `untrustedInput` 污点传染或 Spotlight 安全提示。

## 根因（读码确认）

- [`host-fs-gateway.ts`](../../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L379-L389) 只实现了集合 `classification` 的单调棘轮（`public < internal < confidential`），遗漏了同方向的 `trust` 单调棘轮（`curated < external-untrusted`），导致一旦目录先有 `curated` 索引（包括打包即自带的 `shared/knowledge/index.yaml`），任何后入库的 `external-untrusted` 文档都会被静默“洗白”成 `curated`。

## 复现

1. 在已有 `trust: curated` `index.yaml` 的知识目录（如默认初始化后的 `<cabinetHome>/shared/knowledge/`）作为目标，通过受污染会话（或传 `trust: 'external-untrusted'`）调用 `ingestFileIntoKnowledgeDir` / `ingest_knowledge`。
2. 读取目录 `index.yaml` 并调用 `resolveSeatKnowledgeCollections`。
3. 观察 `trust` 仍为 `curated` 而非 `external-untrusted`。

## 修复方案（候选，未选定）

- **方案 A**：在 [`host-fs-gateway.ts`](../../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts#L379-L389) 同步实现 `trust` 单调升级棘轮：若传入 `input.indexMeta.trust === 'external-untrusted'` 且既有 `index.yaml` 仍为 `curated`，直接原子升级为 `trust: external-untrusted`（或对 `trust` 不同的外源文档自动落入独立的 `untrusted` 子集合/独立目录，避免连带降级原有核心手册）。（代价：若直接同目录升级，原有 `curated` 集合会整库标记为 `external-untrusted`；若拆分目录则不污染干净手册。）
- **方案 B**：允许在 `index.yaml` 支持按文档/子目录的 `untrustedFiles`（或在 `ingestKnowledgeFile` 中将 `effectiveTrust === 'external-untrusted'` 默认分流进 `<targetDir>/external/` 独立子集合并写独立 `trust: external-untrusted` `index.yaml`），使干净手册保持 `curated`、外源资料保持 `external-untrusted`。（代价：微调入库目录结构与去重查找路径。）

## 修好定义
- `growth-coordinator.ts` 中只要 `taint.untrustedInput === true`（不限 `sourceKind`）默认 `effectiveTrust = 'external-untrusted'`；
- `host-fs-gateway.ts` `ingestFileIntoKnowledgeDir` 对既有单集合或多集合（`collections:`）`index.yaml` 实施 `classification` 与 `trust` 双单调棘轮（绝不降级密级或将 `external-untrusted` 洗白为 `curated`）；
- `tests/host/{host-fs-gateway,v6-slice2-growth-coordinator}.spec.ts` 覆盖已有 `curated` 索引升级与负控不降级。

## 落地结果
- 已在 [`host-fs-gateway.ts`](../../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts) 与 [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts) 落地方案 A 双单调棘轮；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui` 与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
