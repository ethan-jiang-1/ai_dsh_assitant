# Agent Note: 幕僚显性蓝图包、DSH 原生能力裁剪与一等知识库架构

Status: implemented

## Problem

在早期 V2–V5 实现中，一名幕僚的完整定义分散在六处隐式位置：全局名册 `cabinet.yaml`、三档静态预设 `cordis.patch.yml`、宿主工具与钩子中的席位/预设分支判断、`SOUL.md` 与 `brain/snapshot.ts` 里的组织描述、全局无差别共享的策展技能目录、以及缺失密级标注的裸 `authorizedDirs`。这造成五类结构性瓶颈：

1. **组织拓扑与路由语义隐式化**：主理人只能看到最小席位清单，新增或克隆席位缺少结构化 `whenToConsult` 与分组契约；默认 4 席示范蓝图混在非自包含种子目录中，用户删席后缺少文件溯源锁，存在包升级覆写或已删席位复生风险。
2. **个体能力粒度粗糙且易越权**：除三档静态 Preset 外，无法按单席向下关闭内置写工具、限定技能子集或独立指定推理档位；若将策展技能直接挂在 Preset 级 `skill-filesystem`，因 DSH `ScopedLayers` 仅允许子层覆盖/增量而不能删除上层技能，无法按席实现真技能隔离。
3. **记忆与知识混为一谈，且触发误报机密审批**：动态/主观的 `MEMORY.md` 受 200 行预算约束，无法承载客观只读参考资料与办公文档；将参考目录塞入裸 `authorizedDirs` 会无差别置位 `confidentialRead`，使读取公开或内部规范后向 `cabinet-external` 发起公网查询时频繁误弹 SHA-256 机密审批卡。
4. **跨实例移植与安全升级缺乏机械契约**：分享或备份单个幕僚容易泄漏私有记忆 `MEMORY.md`、`topics/`、本机绝对路径与机密目录授权；随包蓝图升级缺少 3-way 合并预览与防覆盖保护。
5. **定制边界缺乏持续回归护栏**：三档天花板组合空间、导入零泄漏、3-way 升级、知识索引差分一致性与蓝图包跨档技能合规若仅靠手工抽测，随迭代极易漂移。

## Decision

围绕「极薄本仓领域纯核 + DSH 原生作用域机制承重」，确立四轴显性定制架构与对应耐久验证资产（与 [V2 纪元切代与双包分层](2026-11-28-v2-cabinet-epoch-cutover.md)、[薄宿主单责协调与真接缝验证](2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 及 [四平面 DSH-First 测试工程](../testing/2026-11-29-testing-harness-and-agent-eval-engineering.md) 协同生效）：

1. **随包自闭显性蓝图包与 `.pack-lock.json` 溯源**：
   - 默认高管编队统一收口为随包自闭目录 `packages/dsh-smart-assistant/packs/executive-cabinet/`，包含组织蓝图 `pack.yaml`、共享知识与模板 `shared/`、以及自包含席位目录 `advisors/<id>/{seat.yaml,SOUL.md,MEMORY.md,knowledge/}`；`packages/dsh-smart-assistant/src/core/roster/pack.ts` 负责蓝图加载、向下兼容无 `seat.yaml` 的旧版 `cabinet.yaml`、以及 `<cabinetHome>/.pack-lock.json`（记录文件 SHA-256 与用户已删除席位，阻断包升级覆写与已删席位复生）。
   - `packages/dsh-smart-assistant/src/core/brain/snapshot.ts` 向可委派席位冻结头注入紧凑结构化 `Delegatable Peer Roster`（涵盖角色、预设、密级、`whenToConsult` 与知识集合摘要），新建席位无需改代码即自动接入主理人拓扑。
   - 全局蓝图选择通过 `cabinet-host` 的 Cordis `Config` Schema（`activePack`）声明；日常校验、透视、导包与 3-way 升级预览由 `tools/maintenance/cabinet-cli.ts` 提供确定性 CLI。

2. **两层能力模型（三档物理天花板 + DSH 原生单席向下裁剪）**：
   - 三档静态 Preset（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）继续作为不可突破的物理能力天花板（Gate 4 机械守卫）；`packages/dsh-smart-assistant/src/core/roster/capabilities.ts` 定义单席 `capabilities`（`tools`、`skills`、`modelProfile`）及其严格天花板校验与切档自动收窄（`clampCapabilitiesForPreset`）。
   - 向下工具裁剪采用三层协同：随着 [DSH 0.2.2 迁移与架构边界](2026-12-06-dsh-022-migration-and-boundaries.md) 升级至 `dsh-v0.2.2-rc.5`，DSH `ScopedLayers`（[`vendor/dsh/packages/core/tools/src/index.ts`](../../../vendor/dsh/packages/core/tools/src/index.ts) `ToolView.restrictableNames`）已原生支持在 `agent.ctx` 层直接裁剪所有继承工具——**同时覆盖全局 `tool-fs` 与 Preset 祖先层挂载的 `tool-schedule` / `tool-web` / `tool-fs-search` / `tool-todo` / `tool-present` / `tool-ask-user` / `tool-subagent`**（仅排除 `agent.ctx` 自注册层 `HOST_OWN_TOOLS`）；原生工具提示段（如 `tool:schedule` / `tool:web_search` / `tool:write`）随 `ctx.tools.get(name, scope)` 自动隐藏，配合 `system-prompt/assemble` 与 `checkHardGuardSync` 同步兜底，并在 HMR fiber 卸载时自动撤销。
   - 技能真隔离由 `packages/dsh-smart-assistant/src/host/skill-provider.ts` 在 `agent/created` 通过原生 `agent.ctx.skills.registerProvider(...)` 按席注册过滤后的共享策展技能（核对 `SKILL.md` `metadata.tiers` 与 `metadata.requires-tools`）及席位私有 `advisors/<id>/skills/`；Preset 级 `skill-filesystem` 仅扫描用户扩展目录，避开 `ScopedLayers` 无法向下删技能的限制，并同步驱动模型 `<available_skills>` 与 Web `/skill`。
   - `capabilities.modelProfile`（`reasoningEffort` / `maxTokens`）在 DSH 0.2.2+ 中分别通过 `agent.model.select()`（推理档位）与宿主 `agent/request`（`maxTokens`）及子代理 `agentOptions` 泛化生效（见 [DSH 0.2.2 迁移与架构边界](2026-12-06-dsh-022-migration-and-boundaries.md)），去除对特定示范席位 ID 的硬编码。

3. **一等知识集合、精细 Lite-IFC 与惰性 `kb_search`**：
   - `packages/dsh-smart-assistant/src/core/knowledge/catalog.ts` 显式区分动态记忆（`MEMORY.md`）与客观只读知识集合（`shared/knowledge/`、`advisors/<id>/knowledge/` 及声明式 `knowledge:` 挂载），每个集合携带 `classification`（`public | internal | confidential`）与 `trust`（`curated | external-untrusted`），并向冻结头输出紧凑 L0 目录索引。
   - `packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts` 提供 `CabinetKnowledgeIndex`：复用 `document-reader.ts` 办公文档提取与 `tokenizeLexical` 中文 2-gram 分词，参照 DSH `session-query-sqlite` 的 `openAt: first-search` 模式惰性 `await import('node:sqlite')` 建 FTS5 派生缓存于 `dshCachePath({ dshHome }, 'cabinet', 'kb-index.db')`（含损坏删库自愈与纯 JS 词法等价回落，零第三方包）。宿主在全三档注册 `kb_search` 工具并收编席位 `topics/` 目录。
   - Lite-IFC（`service.ts`、`ifc-hooks.ts`、`guard.ts`）按集合与授权目录声明的 `classification` / `trust` 精准染色：`public` / `internal` 读与检索不触发 `confidentialRead`；`confidential` 读与检索立即置位 `confidentialRead` 且在 `cabinet-external` / `internal` 席位双层硬拒；`external-untrusted` 立即置位 `untrustedInput` 并包裹 `<untrusted_external_data>`；只读知识目录全域禁写。

4. **安全移植、薄 UI 增量与四类耐久验证资产**：
   - `packages/dsh-smart-assistant/src/core/roster/portability.ts` 实现席位导出/导入与 6 态 3-way 蓝图升级规划：导出强制复用 `cloneSeatSafe` 剥离 `MEMORY.md`、`topics/`、`currentSessionId`、`authorizedDirs`、`mount` 与 `confidential` 知识；导入拒绝软链、路径穿越、私密泄漏与跨档越权。
   - `packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx` 与 `packages/dsh-smart-assistant/src/client/panels/routines-panel.tsx` 仅做薄表单与抽屉增量（支持编辑 `whenToConsult`、技能模式、只读模式、推理档、授权目录密级与例程增删），并通过 Gate 2 域分层依赖与 Gate 7b 结构纯净度校验。
   - 配套沉淀四类耐久测试与门禁资产：纯核不变量与差分测试 `tests/core/customization-invariants.spec.ts`（覆盖天花板全矩阵、导入零泄漏、3-way 合并真值表与 SQLite/纯 JS 检索等价）、Gate 8 蓝图包单源契约门禁（`checks/gates/composition.ts` 直接复用 `cabinet-cli.ts validate --json`，配 `tools/maintenance/probe-gates.ts` 负控探针）、客户端 DOM + API 双 Oracle 断言（`tests/client/cabinet-ui-slots.spec.ts`）以及第 7 簇行为评测 `checks/eval/cases/cluster_cabinet_customization.yaml`。

## Alternatives considered

- **为每个自定义席位动态生成 DSH Agent Preset**：会破坏三档物理隔离的可审计性，使 Gate 4 与 `cordis.patch.yml` 静态闭包约束失效，并放大跨档越权风险。
- **在旧认知上将 `tools.restrict()` 限死为只能裁剪全局工具**：早期版本仅支持裁剪全局工具层，但钉住的 `dsh-v0.2.2-rc.5`（`vendor/dsh/packages/core/tools/src/index.ts` 与 `vendor/dsh/packages/core/tools/tests/scoped.spec.ts`）已将 `ToolView.restrictableNames` 扩展到全部继承层（全局 + Preset 祖先层），仅豁免 `agent.ctx` 自己的 `own` 层；`verify-tool.ts` 与 `state-and-seat.ts` 已同步改为基于 `agent.ctx.tools.schemas(agent)` 与 `restrictableNativeToolsForPreset(preset)` 放行 Preset 层工具，无需将更多工具上移全局层。
- **在 Preset 级 `skill-filesystem` 保留全量策展技能并用子层剔除**：DSH `ScopedLayers` 的设计只允许子层覆盖或增量注册而不能删除上层技能，无法实现真正的单席技能白名单隔离。
- **引入外置向量数据库或第三方 RAG / Eval 框架**：违背零重型第三方包与零外置守护进程边界（见 [V1 外置服务路线否决](../../rejected/architecture/2026-11-27-v1-pivot.md) 与 [重型第三方生态包否决](../../rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)），也增加跨平台打包与损坏恢复成本。
- **用 `checks/gates/` 手写一份影子蓝图校验器替代调用 `cabinet-cli.ts`**：会制造双事实源，在 `capabilities.ts` 或 `pack.ts` 演进后产生假绿漂移。

## Consequences

- **收益**：用户与维护者可通过单一自包含目录 `packs/<id>/` 与声明式 `seat.yaml` / `index.yaml` 定制幕僚组织、能力、技能与知识库，同时由静态三档 Preset、原生钩子与 Gate 8 单源校验机械守住物理安全天花板；公共/内部知识库彻底摆脱机密审批误报，离线办公文档支持免外网中文检索；导出/升级契约保证私有记忆零外泄与零覆盖。
- **代价与维护义务**：新增随包策展技能时须维护 `SKILL.md` 的 `metadata.tiers` 与 `metadata.requires-tools`，并随 `packs/` 变更通过 `pnpm cabinet:validate` 与 Gate 8 校验；修改 Preset 内置工具名时须同步复核 `verify-tool.ts` 中 `system-prompt/assemble` 与 `checkHardGuardSync` 的裁剪集合；客户端抽屉增量须持续守住 Gate 2 域分层依赖与 Gate 7b 结构纯净度 / CSS Modules 卫生门禁。
