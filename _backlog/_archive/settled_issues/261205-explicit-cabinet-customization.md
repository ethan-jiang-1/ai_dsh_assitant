---
status: 已结
opened: 2026-12-05
---

# 收口：幕僚显性化与可定制架构（DSH-First：蓝图包 · 原生能力裁剪 · 知识集合 · 薄 UI）

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent — P1–P4 全量切片、RE-01..04 耐久测试资产、全量门禁/探针、CDP J1–J8/4 视口几何与发版地板全绿 ｜ 可关闭：是 ｜ 正本：[2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md](../../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md)

## 外部结果三要素

- **触发**：当前一名幕僚的定义割裂在 6 处（`cabinet.yaml`、`cordis.patch.yml`、`verify-tool`/`brain-hooks`/`roster-bridge` 硬编码、`SOUL.md`+`snapshot.ts`、全局共享 13 技能、`routines.json`+裸 `authorizedDirs`），存在主理人组织失明、无法按席裁剪工具/技能、`knowledge` 缺失且 `authorizedDirs` 误触发机密审批、删席升级复生、编辑 `SOUL.md`/席位不实时生效等盲区；调研正本见 [`261205-cabinet-customization-architecture.md`](../research/261205-explicit-cabinet-customization/261205-cabinet-customization-architecture.md)。用户明确按仓维护 owner 视角采纳长期正确架构方案。
- **用户得到**：自包含显性蓝图包 `packs/executive-cabinet/`（`pack.yaml` + `advisors/<id>/seat.yaml`）、结构化 `RosterDirectory` 与新建自动接入、`.pack-lock.json` 防复生与 3-way 升级、基于 DSH 原生 `tools.restrict` / `skills.registerProvider` / `'agent/request'` 的细粒度能力定制、三层 DSH-First 知识集合（3a 原生层 + 3b 惰性 `node:sqlite` FTS5）与精细 Lite-IFC、安全导包 CLI 及不破 Gate 7b 预警线的薄 UI 抽屉。
- **完成条件**：`P1–P4` 垂直切片全部落盘，对应五级台阶测试与全仓门禁/发布地板/CDP 旅程全绿，产出新 `implemented/` Architect Note 并归档本卡与调研目录。

---

## 整体架构脉络（四轴收口，让仓库易消化）

本议题的核心思路不是重写底座，而是用**极薄 4 块本仓核 + 9 项 DSH 原生能力承重**：

1. **轴 1 · 组织与蓝图显性化**：把 `seeds/default-showcase/` 升格为自包含蓝图 `packs/<packId>/`（`pack.yaml` + `shared/{MEMORY.template.md,knowledge/}` + `advisors/<id>/{seat.yaml,SOUL.md,MEMORY.template.md,skills/,knowledge/}`），向下兼容无 `seat.yaml` 的 v1 `cabinet.yaml`；由 `cabinet-core/roster/` 编译结构化 `## Delegatable Peer Roster`（职责/档位/密级/`whenToConsult`/知识摘要）自动注入主理人冻结头；`<cabinetHome>/.pack-lock.json` 记录 `sha256` 实现防删席复生与 3-way 无损升级。
2. **轴 2 · 能力定义（3 档天花板 + DSH 原生作用域裁剪）**：保留 `cabinet-general` / `cabinet-external` / `cabinet-sealed` 静态 Preset 作不可突破上限（Gate 4），将 `seat.yaml` `capabilities` 1:1 映射到原生 `agent/created` 钩子：`agent.ctx.tools.restrict({ deny })` 向下隐藏工具、`agent.ctx.skills.registerProvider(...)` 按席隔离共享与专属技能、`agent/request`+`agentOptions` 泛化推理档位与模型提示；`SKILL.md` `metadata` 支持可选 `requires-tools`/`tiers` 编译期校验，杜绝工具幻觉。
3. **轴 3 · 一等知识库与精细 Lite-IFC**：清晰分界 `Memory`（动态/主观/`<= 200` 行）与 `KnowledgeCollection`（客观/只读/带 `classification: public|internal|confidential` 与 `trust: curated|external-untrusted`）。分两档承接：**3a 纯原生层**（小口径进 `skills/<name>/references/`；本地文本与远程库走 `grep/glob/read`、`@file`、`dsh-mcp-client`/`mcp-resources` + L0 冻结头目录 + 精细 Lite-IFC 消除 `public/internal` 误触发机密审批）；**3b 按需二进制检索层**（复用 `document-reader.ts` + `tokenizeLexical` + 参照 `session-query-sqlite` `openAt: first-search` 惰性 `await import('node:sqlite')` 派生缓存于 `dshCachePath({ dshHome }, 'cabinet', 'kb-index.db')`，零第三方包）。
4. **轴 4 · Repo 地图、CLI 与薄 UI 收口**：新增 `docs/guides/customization.md` 与 `cabinet:validate` / `cabinet:inspect` / `export-seat` / `import-seat` CLI 承担重校验与透视；全局选项（`activePack` 等）融入 `cabinet-host` Cordis `Config` Schema；编辑 `seat.yaml`/`SOUL.md`/知识挂载后实时清理空白会话冻结头或发 B8 通知；`cabinet-panel.ts` 仅做增量抽屉，严守 Gate 7b 预警线之下。

---

## 已知与未决（历史 ADR、硬门禁与 4 项待拍板）

- **历史 ADR 与否决边界核对（已查 `docs/contracts/`、`notes/rejected/`、`_backlog/triggers.md`）**：
  - 严守 [`vendor/UPSTREAM.md`](../../../vendor/UPSTREAM.md) 与 Gate 5：`vendor/dsh/` 绝对只读。
  - 严守 [`2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md`](../../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md) 与 [`docs/contracts/presets.md`](../../../docs/contracts/presets.md) §二：禁止引入重型第三方依赖或非闭包实验包（如 `dsh-experimental-agent-team` 缺三档物理隔离且为临时 Spawn，仅借鉴 Session Projection 范式）；`cabinet-core` 保持零 `@deepseek-ai/*` 导入（Gate 1）。
  - 严守 [`2026-11-27-v1-pivot.md`](../../../notes/rejected/architecture/2026-11-27-v1-pivot.md)：1 席 = 1 原生根会话、绝不禁用原生 `ui-sidebar`（Gate 3）、绝不引入外置记忆/Vector 守护进程；`node:sqlite` 仅允许作为可删重建的惰性本地派生缓存（同构 DSH `session-search.db`）。
  - **关键实现缝隙提示（Phase 2 必注意）**：实查 `vendor/dsh/packages/skill/skill/src/index.ts`，`ScopedLayers` 子层只能增/覆盖不能删上层技能。因此 Phase 2 实施技能真隔离时，须将 `bundledSkillDir`（`presets/assistant/skills`）从 `cordis.patch.yml` 与 `headless.patch.yml` 三档 Preset 级 `skill-filesystem` 迁交 `cabinet-host` 通过 `ctx.skills.registerProvider(...)` 按席过滤注入，Preset 级 `skill-filesystem` 仅保留 `<dshHome>/cabinet/skills` 与 `<dshHome>/skills`，并同步守住 Headless 与 Gate 8 一致性。
  - **预算约束**：`src/client/` 逻辑 TS 必须严守 `< 2,700` 行零预警余裕（Gate 7b 硬限 3,000 行）；`packages/dsh-smart-assistant/package.json` `files[]` / `exports[]` / Gate 12 必须完整囊括新增 `packs/`。

- **已定案的 4 项设计边界（长期架构视角定稿）**：
  1. **蓝图包位置**：直接将 `packages/dsh-smart-assistant/seeds/default-showcase/` 演进为随包自闭目录 `packages/dsh-smart-assistant/packs/executive-cabinet/`（单一正本 `pack.yaml` + `advisors/<id>/seat.yaml`，零双份拷贝同步税）。
  2. **知识库节奏（3a + 3b 分模块同阶段收口）**：`P3` 拆为两个清晰子切片——先落 `3a`（零 SQLite 依赖的纯 DSH 原生知识层：L0 目录 + 精细 Lite-IFC + `skills/*/references/` + 原生 `grep/read` + MCP 资源），紧接落 `3b`（惰性 `await import('node:sqlite')` FTS5 派生缓存 + `kb_search` + 收编 `topics/`），保证长期能力完整且零污染非二进制路径。
  3. **默认示范知识库**：为 `chief`、`finance` 等预置精简可读的 `shared/knowledge/` 与专属 `knowledge/` 示范文件（带 `index.yaml` 密级元数据），让仓内形态自明且支持端到端契约实测。
  4. **近期组织拓扑**：坚守 `hub-and-spoke`（单主理人 + 专席单跳 + 显性分组与 `routing` 契约），`pack.yaml` `organization` 字段结构化预留可扩展空间而不放开多跳污点放大面。

---

## 验收标准

| 行为（Behavior） | 类别 | 输入 / 前置状态 | 通过 / 失败信号 | 负例与恢复路径 | 证据归属（Evidence owner） | 人工裁决 |
|---|---|---|---|---|---|---|
| **P1 显性蓝图与路由注入**：`packs/executive-cabinet/` 引导、新席自动接入拓扑、v1 `cabinet.yaml` 兼容与 `.pack-lock.json` 防复生 | Deterministic + Orchestration | 全新 `<cabinetHome>` / 老 v1 `cabinet.yaml` / 删除某示范席位 / 新建含 `whenToConsult` 席位 | 冻结头出现结构化 `## Delegatable Peer Roster`；新席立即可由 `cabinet_ask` 派单；编辑 `SOUL.md`/`seat.yaml` 空白会话即清快照 | 已删席位重启不复生；用户修改过的文件 3-way 升级不覆盖；v1 无 `seat.yaml` 无损加载 | `tests/core/roster-and-rotation.spec.ts` · `tests/host/cabinet-composition.spec.ts` · `tests/host/prompt-and-schema-snapshot.spec.ts` · `pnpm check` | 无 |
| **P2 原生能力裁剪与技能隔离**：三档天花板不可越界，`tools.restrict` / `skills.registerProvider` / `agent/request` 在 `agent/created` 生效（含子代理） | Deterministic + Orchestration | 跨档违规声明（如 `sealed` 配 `tool-web` 或不兼容 `SKILL.md`） vs 合规只读/限技能席位 | `cabinet:validate` 与加载期硬拒跨档越权；`toolRuntime.view` 与 `<available_skills>` 按席隔离；Web `/skill` 仅见本席技能 | `cabinet-sealed` 声明需 `schedule_create` 技能报校验错；Headless 组合无 `cabinet-roster` 且技能基座不回归 | `tests/host/security-tool-matrix.spec.ts` · `tests/host/skill-and-form-schema-parity.spec.ts` · `tests/host/cabinet-composition.spec.ts` · `tests/checks/v2-gates.test.mjs` | 无 |
| **P3 知识集合、精细 Lite-IFC 与（3b）FTS5 检索**：区分 `Memory`/`Knowledge`，精准污点与（若启用 3b）二进制办公文档中文召回 | Deterministic + Orchestration | 分别挂载 `public`/`internal`/`confidential` 与 `external-untrusted` 集合；含 PDF/XLSX/MD 语料 | `general` 读 `public/internal` 不触发机密审批卡；读 `confidential` 后派外联 **100% 弹审批**；`3b` `kb_search` 命中文词并返回行/页锚点 | `external` 挂载 `confidential` 集合校验/运行时双拒；`external-untrusted` 自动包裹 `<untrusted_external_data>`；`kb-index.db` 损坏删库自愈 | `tests/core/ifc-and-calc.spec.ts` · `tests/host/ifc-taint-hardening.spec.ts` · `tests/core/brain-and-verify.spec.ts` · `tests/host/real-loop-replay-and-chaos.spec.ts` | P3 完成后可另配真实 Key 抽检行为清晰度 |
| **P4 可移植导包与薄 UI 抽屉**：`export-seat`/`import-seat` 安全剥离、3-way 升级与 `cabinet-panel.ts` 抽屉编辑；严守 Gate 7b | Deterministic + Orchestration | 含 `MEMORY.md`、活跃 `currentSessionId` 与绝密挂载的席位；1440×900 与窄视口 | 导出包零私有记忆/会话 ID/本机绝对路径；UI 抽屉修改技能/知识/推理档立即落盘生效；`clientBudgetNotice` 维持 `null` | 非法导入包 schema/路径穿越被拒；浏览器端 CDP 旅程与脏态 4 视口几何不变量全绿 | `tests/client/cabinet-ui-slots.spec.ts` · `tests/client/slot-runtime-integration.spec.ts` · `tests/composition/v2-bundle.spec.ts` · `pnpm cdp:journeys` · `pnpm walk:dirty` | 抽屉信息密度与中文文案需人眼确认 |
| **打包自闭与跨面门禁**：包内 `packs/` 随 tarball 分发且无源泄漏，所有改动过全量门禁 | Deterministic | `npm/pnpm pack` 产物、干净 web/headless profile 安装 | `pack-parity`、`release-smoke`、`install-parity`、`pnpm verify`（17 项）全绿 | 缺失或越权 `packs/` 引用在 Gate 1/4/8/12 见红阻断 | `pnpm check && pnpm pack-parity && pnpm release-smoke && pnpm install-parity` | 无 |

---

## 切片台账（推荐按 4 个独立可验证切片推进）

> 落地节奏建议：每个切片独立落提交锚点并跑通对应测试台阶（导出守卫 → 行为 spec → HMR-safety → REAL composition → 组装转录）；若任一切片体量扩大，也可由本卡作为总单派生独立 Phase 子卡执行。

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| **P1 · 组织与蓝图显性化** | `packs/executive-cabinet/` 蓝图格式 + v1 `cabinet.yaml` 兼容编译、`.pack-lock.json` 防复生、结构化 `RosterDirectory` 与新建/克隆自动接入、编辑即时清快照/B8 同步、`docs/guides/customization.md` + `cabinet:validate`/`inspect` CLI、打包与 Gate 12/13 更新（几乎零改动 `src/client/`） | 已完成 | `pnpm cabinet:validate` OK、`pnpm check`（432/432 + 17/17 门禁）与 `pnpm pack-parity` 全绿 |
| **P2 · 个体能力与技能真隔离** | `SeatCapabilities` 天花板校验、解耦 `preset` 硬编码、`agent/created` 接入 `tools.restrict` + `system-prompt/assemble` 裁剪 + `skills.registerProvider`（迁离 Preset `bundledSkillDir` 并保持 Headless/Gate 8 parity）+ `'agent/request'`/`agentOptions`、`SKILL.md` `requires-tools`/`tiers` 校验与真实组合测试 | 已完成 | `pnpm cabinet:validate` OK、`pnpm check`（434/434 + 17/17 门禁）与 `pnpm pack-parity` 全绿 |
| **P3 · 一等知识库与精细 IFC** | `3a`：`KnowledgeCollection`、`shared/knowledge/` & `advisors/<id>/knowledge/`、L0 冻结头目录、`authorizedDirs` 精细密级/可信度污点、`skills/*/references/` 与 `dsh-mcp-client`/`mcp-resources` 文档契约；`3b`（按拍板）：惰性 `node:sqlite` FTS5 + `document-reader.ts` `kb_search` + 收编 `topics/` | 已完成 | `pnpm cabinet:validate` OK、`pnpm check`（438/438 + 17/17 门禁）与 `pnpm pack-parity`（50 文件）全绿 |
| **P4 · 导包升级与薄 UI 收尾** | `export-seat` / `import-seat`（强制 `cloneSeatSafe` 剥离）、3-way 蓝图升级提示、`cabinet-panel.ts` 统一席位抽屉与 Routine UI 完善（严守 Gate 7b `< 2,700` 预警线）、全量 `cdp:journeys` / `walk:dirty` / 发版地板验收 + 新建 `implemented/` Architect Note 收口归档 | 已完成 | `pnpm check`（441/441 + 17/17 门禁，Gate 7b `clientBudgetNotice === null`）、`pnpm pack-parity`（50 文件）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口）、`pnpm release-smoke` 与 `pnpm install-parity` 全绿 |
| **RE-01..04 · 耐久测试与门禁资产** | `tests/core/customization-invariants.spec.ts`（144 组合天花板矩阵/导包零泄漏/6 态 3-way 合并/FTS5 差分等价）、Gate 8 单源蓝图校验 + `probe-gates.mjs` 负控、`cabinet-ui-slots.spec.ts` DOM+API 双 Oracle 与第 7 簇 `cluster_cabinet_customization.yaml` 行为评测 | 已完成 | `pnpm probe:gates`（16/16）、`pnpm eval -- --mode noop --suite cabinet_customization`（0/3 FAIL 自证尺子有效）、`pnpm eval -- --mode replay --metamorphic --suite cabinet_customization`（3/3 `pass^3=1.000`, `MR0_flaky=0.00`）与全量 `pnpm check` 全绿 |

---

## 关闭条件

- `P1–P4` 与 `RE-01..04` 切片全部达成且按 [`docs/testing.md`](../../../docs/testing.md) 跑通 `## 验收标准` 全部证据（`pnpm check`、`pnpm probe:gates`、`pnpm pack-parity`、`pnpm release-smoke`、`pnpm install-parity`、`pnpm cdp:journeys`、`pnpm walk:dirty`、`pnpm eval -- --mode replay --metamorphic`）；
- 本议题产出的架构边界与长期决定已沉淀为 [`2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md`](../../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md)，并同步更新 [`docs/architecture.md`](../../../docs/architecture.md)、4 份 [`docs/contracts/`](../../../docs/README.md)、[`docs/policy.md`](../../../docs/policy.md) 与 [`docs/testing.md`](../../../docs/testing.md) 现态正文；
- [`261205-explicit-cabinet-customization/`](../research/261205-explicit-cabinet-customization/README.md) 完成结论收口并随同本卡一起归档。
