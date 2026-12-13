---
status: 已结
opened: 2026-12-13
---

# 收口：BUG-637–BUG-651 全量安全与运行态缺陷系统性修复

> 立卡：2026-12-13 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已逐切片核验全部 15 张卡修好定义并跑绿 Node 24 全量验证地板（`pnpm check` 87/87 套件 722/722 测试 + 17/17 门禁、`pnpm probe:gates` 26/26、`pnpm check:ui` 10 文件 125/125 + `walk:dirty`、`pnpm e2e` 12/12） ｜ 授权：用户 2026-12-13 `/goal` 批准全量计划与 4 项 P0 口径并指令静默自主推进

**问题与期望结果：** 经 `d04bd41` 后的多轮 E2E 回归探针与实机 CDP 走查，`_backlog/bugs/` 累积 15 张活跃缺陷卡（`BUG-637`–`BUG-651`，含 4×P0 / 11×P1），集中在 6 个系统性根因簇：① Sentinel ToolPolicy & Lite-IFC 围栏精度（非浏览器 MCP 跳过 5b/5c/5d、Fetch/Chrome MCP 绕过防泄密与 URL 围栏、`cabinet_calc` `checkPath` 传入 `'read'` 被 `disableNativeTools: ['read']` 误杀）；② 知识库索引隔离、密级入库与可信度棘轮（`seat-topics` 共用 ID 且缺少 `root_path`/`abs_path` 围栏、`confidentialRead` 会话 `ingest_knowledge` 直写外联席、已有 `index.yaml` 合入不可信文档不升级 `trust`）；③ 文档解析无上限 DoS（`.xlsx` 超大列坐标触发 `RangeError: Invalid array length` 击穿提取/路由并删除 `kb-index.db`）；④ 宿主会话守卫、回执缓存与冷态专事（`agentPresets.select` 漏掉 `primary-topic` 与绑定子代理、`bundleCache` 忽略宿主回执、`relocateDeskDir` 忽略冷态未加载在办专事）；⑤ 休眠综合与记忆冲突防洗白（`sleep` 提升未确认外源提案并曝光 `cabinet-sealed` 记忆数值、外源会话带 `replaces` 绕过 `conflicts.json` 冻结）；⑥ 席位切档、技能/规则持久化与 Growth 状态机（席位编辑器切档带旧能力字段致 400、`mergeSkillFrontmatter`/规则写入撤回破坏元数据与 200 行上限/并发编辑、`resolveProposal` 允许 `dismiss` 已生效记录且 `ingest-deliverable` 静默篡改 `scope: 'shared'`）。期望按 S1–S7 系统性修复并消灭同类暗坑、补齐五级台阶回归与负控测试、同步合同/Note/图谱、跑绿全部验证地板并归档全部 15 张缺陷卡与本收口卡。
**当前情况：** S1–S7 已全部完成：Node 24 下 `pnpm docs:atlas`（34,247 chars）、`pnpm check`（5/5 typecheck、`0` oxlint、0 dup 克隆、87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui`（10 文件 125/125 客户端测试 + `walk:dirty` 6 视口几何/暗色英文零泄漏）与 `pnpm e2e`（12/12 冻结浏览器旅程）全绿，`vendor/dsh/` 零改动；15 张缺陷卡与本收口卡同变更结案归档。
**未决问题：** 无。
**下一步：** 已结案归档，后续按现态安全/数据契约与 owner Note 演进。

## 已知与未决

- **历史 ADR 与否决边界核对**：
  - 已读受影响域合同 [`docs/contracts/security.md`](../../../docs/contracts/security.md)、[`docs/contracts/data-model.md`](../../../docs/contracts/data-model.md)、[`docs/testing.md`](../../../docs/testing.md)、[`docs/policy.md`](../../../docs/policy.md)；
  - 已读 [`notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md`](../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md)、[`notes/rejected/`](../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../triggers.md)：严格遵守 `vendor/dsh/` 绝对只读铁律、零重型第三方依赖与单包目录接缝，不新增第四档预设。
- **已拍定策略口径（2026-12-13）**：
  1. `BUG-637`：移除 `if (isNonBrowserMcp) continue` 一刀切跳过；`ToolPolicyRuleInput` 支持可选 `pathSemantics?: 'local-fs' | 'remote-route'`（默认 `'local-fs'`，单调收紧）及对应 `isMcpMutatingToolName`/写参数识别与控制面全禁。
  2. `BUG-638`：扩充 `isBrowserMcpTool` / `isBrowserOrWebTool` 并支持可选 `channelKind`；`confidentialRead` 硬拒所有公网/浏览器及带 `http(s)://` URL 的 `mcp__*` 工具；Layer 2 DNS SSRF 同步覆盖 `isBrowserOrWebTool`。
  3. `BUG-639`：`catalog.ts` 改为 `${seat.id}-topics`；`index-engine.ts` SQLite Schema 升至 v3（增加 `root_path` 列、`doc_key` 含根哈希、双向核验 `(collection_id, root_path)` 与 `abs_path`）。
  4. `BUG-640` / `BUG-645`：`confidentialRead` 会话模型工具 `ingest_knowledge` 直写 `cabinet-external` 硬拒，降级/跨席写入禁自动落盘并强制进 `confidentialContext` 复核；`host-fs-gateway.ts` `index.yaml` 同步实行 `classification` + `trust` 双单调棘轮，`taint.untrustedInput` 交付物默认 `external-untrusted`。
  5. `BUG-646` / `BUG-651`：外源污染会话即使带 `replaces` 仍强制冻结进 `conflicts.json`；`resolveProposal` 强制单调状态机守卫（409），`ingest-deliverable` 控制面显式标记 `principalInitiated: true` 且严禁静默改写请求 `scope` 返 200。

## 验收标准

1. `BUG-637`–`BUG-651` 全部满足各自 `## 修好定义`，且均有对应 `tests/core/`、`tests/host/` 或 `tests/client/` 确定性回归与负控用例覆盖。
2. `docs/contracts/security.md`、`docs/contracts/data-model.md`、owner Note `2026-12-13-sentinel-tool-policy-and-companion-seams.md` 与 `pnpm docs:atlas` 同步刷新。
3. Node 24 下 `pnpm check`、`pnpm check:ui`、`pnpm e2e` 与 `pnpm probe:gates` 全部实跑通过，且 `vendor/dsh/` 零改动。
4. 15 张缺陷卡全部归档进 `_backlog/_archive/fixed_bugs/`，本收口卡结案归档进 `_backlog/_archive/settled_issues/`。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | ToolPolicy / Lite-IFC 围栏精度 & `cabinet_calc`（BUG-637/638/641） | 已完成 | `tool-catalog.ts`、`tool-policy.ts`、`tool-policies.schema.json`、`src/index.ts`、`guard.ts`、`ifc-hooks.ts`、`verify-tool.ts`；经 `ifc-and-calc`/`tool-policy`/`schema-sync`/`ifc-taint-hardening`/`security-tool-matrix` 验证通过 |
| S2 | 知识库索引隔离、密级入库与可信度棘轮（BUG-639/640/645） | 已完成 | `catalog.ts`、SQLite Schema v3 `index-engine.ts`、`host-fs-gateway.ts`、`growth-coordinator.ts`、`ambient-dock.tsx`、`memory-hub-panel.tsx`；经 `knowledge-and-ifc`/`host-fs-gateway`/`v6-slice2-growth-coordinator`/`v6-growth-slots` 验证通过 |
| S3 | `.xlsx` 列坐标 DoS containment 与索引容错（BUG-643） | 已完成 | `document-reader.ts` 稀疏 `Map` + `MAX_XLSX_COL_INDEX = 16_383` / `MAX_XLSX_COL_GAP = 64` / `MAX_XLSX_CELLS_PER_ROW = 4_096` + 异常兜底；经 `document-reader-limits`/`knowledge-and-ifc`/`cabinet-routes` 验证通过 |
| S4 | 宿主预设守卫、回执缓存失效与冷态专事搬家（BUG-642/647/648） | 已完成 | `roster-bridge.ts`（覆盖 `primary-topic` 与绑定子代理）、`host-fs-gateway.ts` + `deliverable-routes.ts`（`getVerificationReceiptsSignature`）、`seat-lifecycle.ts`（`reconcileActiveMatters` + 冷态在办专事阻断）；经 `ifc-taint-hardening`/`cabinet-routes`/`cabinet-service-contracts` 验证通过 |
| S5 | 休眠综合防洗白防泄密 & 外源 `replaces` 冲突冻结（BUG-644/646） | 已完成 | `sleep.ts`、`growth-coordinator.ts`、`brain/proposals.ts`（`findReplacementTargetLine`）、`brain-hooks.ts`、`brain-routes.ts`；经 `v6-slice3-sleep-and-hub`/`v6-slice2-growth-coordinator`/`cabinet-routes`/`ifc-taint-hardening` 验证通过 |
| S6 | 席位切档、技能/规则持久化与 Growth 状态机（BUG-649/650/651） | 已完成 | `cabinet-panel.tsx`（`buildSeatToolsCapabilities`）、`core/types.ts`、`growth/proposals.ts`（YAML frontmatter 合并 & `applyMemoryBullet`/`revertMemoryBullet` 委托）、`growth-coordinator.ts`、`growth-routes.ts`；经 `v6-slice2-growth-core`/`v6-slice2-growth-coordinator`/`cabinet-routes`/`cabinet-ui-slots` 验证通过 |
| S7 | 文档/Note/图谱同步、全量验证地板、15 卡与本卡归档 | 已完成 | `docs/contracts/{security,data-model}.md`、owner Note、`pnpm docs:atlas`（34,247 chars）、`pnpm check`（87 文件 722/722 + 17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui`（10 文件 125/125 + `walk:dirty`）、`pnpm e2e`（12/12）全绿，`vendor/dsh/` 零改动 |

## 关闭条件

全部切片完成且全量验证地板全绿后，15 张缺陷卡与本收口卡同变更结案归档。
