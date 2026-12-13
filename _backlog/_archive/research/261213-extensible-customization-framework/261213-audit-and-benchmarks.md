---
topic: 本仓显性定制底座现状审计、5 堵隐性墙实证与 DSH / Muse / Grok Bot / Dots 对照
intent: 为后续架构演进选型提供经仓内源码与外部标杆双源核实的问题清单与机制依据
---

# 现状审计与标杆对照：显性化定制边界与扩展缺口

> **证据分级约定**：本文件区分三类依据——`[源码实证]`（直接核对本仓与 `vendor/dsh/` 源码/配置）、`[消化语料]`（来自 `~/deepseek-harness/_digested/` 与 `_faq_on_digested/` 的机制梳理）、`[外部公开资料]`（对 xAI Grok Bot / Meta Muse / OpenAI Dots 公开架构资料的归纳，不视为本地源码证据）。

---

## 一、已有显性定制底座盘点（不要推倒重来的资产）`[源码实证]`

经过 V2–V6 几轮建设，本仓已经形成一套清晰、可机械校验的“宣言式蓝图包 + DSH 原生能力裁剪”底座，正本分散在以下锚点：

1. **自包含蓝图包与防覆写溯源**：默认 4 席编队收口于 [`packages/dsh-smart-assistant/packs/executive-cabinet/`](../../../packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml)（`pack.yaml` + `shared/` + `advisors/<id>/{seat.yaml,SOUL.md,MEMORY.md,knowledge/}`），运行态由核心零示范席位 ID 硬编码驱动（Gate 01），并通过 `<cabinetHome>/.pack-lock.json` 防包升级覆写与防删席复生（[显性蓝图 Note](../../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md)）。
2. **两层能力模型**：三档静态 Preset（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）充当物理天花板，单席 `seat.yaml` `capabilities`（`tools.fsMode` / `tools.calc` / `tools.sessionRecall` / `tools.disableNativeTools` / `skills.mode` / `modelProfile`）通过 DSH 原生 `agent.ctx.tools.restrict()` 与 `agent.ctx.skills.registerProvider()` 向下裁剪（[`capabilities.ts`](../../../packages/dsh-smart-assistant/src/core/roster/capabilities.ts) · [`skill-provider.ts`](../../../packages/dsh-smart-assistant/src/host/skill-provider.ts)）。
3. **一等知识集合与精细 Lite-IFC**：`shared/knowledge/`、`advisors/<id>/knowledge/` 与 `mount` 显式区分 `classification`（`public | internal | confidential`）与 `trust`（`curated | external-untrusted`），配合惰性 SQLite FTS5 `kb_search` 与纯同步 `checkHardGuardSync`（[`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts)）。
4. **Fresh Agent 认知与工具链**：已有定制手册 [`docs/guides/customization.md`](../../../docs/guides/customization.md)、技能入口 [`.agents/skills/cabinet-customization/SKILL.md`](../../../.agents/skills/cabinet-customization/SKILL.md)、因果地图 [`docs/reference/cognitive-procedural-map.md`](../../../docs/reference/cognitive-procedural-map.md)、以及无密钥 CLI（[`tools/maintenance/cabinet-cli.ts`](../../../tools/maintenance/cabinet-cli.ts)：`validate` / `inspect` / `preview-prompt` / `init-pack` / `init-seat` / `export-seat` / `import-seat` / `upgrade-preview`）。
5. **V6「对话即养成」**：非 `ephemeral` 根会话支持 `propose_skill` / `ingest_knowledge` 与睡眠综合提案（[能力增长 Note](../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md)）。

---

## 二、源码实证：Fresh Agent 与长期定制撞上的 5 堵“隐性墙”`[源码实证]`

换位为“刚接手本仓的 Fresh Coding Agent，或要把个人助手定制到新领域/外部连接器的开发者”，逐行核对源码会发现 5 处结构性断崖与隐性知识税：

### 墙 1：「改数据」与「改内核源码」之间存在断崖，缺失 DSH 中间两层

- 现有心智模型呈二元分裂：数据能表达的改 `packs/`，表达不了就必须直接改 [`packages/dsh-smart-assistant/src/`](../../../packages/dsh-smart-assistant/AGENTS.md)。
- **组合层焊死外壳与底座**：[`cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml)（416 行）把三档安全与核心宿主（`cabinet-host`、`cabinet-roster`、三档预设、`tool-working-directory` 禁用、`tool-fs` 上移）与 26+ 条面向非技术高管的 UI/开发入口禁用（`ui-plugin-manager`、`entry-customization`、`ui-agent-team`、`ui-settings-plugins` 等，见 [`docs/contracts/product.md`](../../../docs/contracts/product.md#L20-L58)）写在同一份 Patch 中。继承者若想为高阶个人用户或团队打开原生 MCP 管理页、插件管理器或 Agent Teams，必须直接改动核心 Patch 并面对 Gate 8 台账双向校验。
- **缺伴生插件契约**：[`src/index.ts`](../../../packages/dsh-smart-assistant/src/index.ts) 与 [`src/roster.ts`](../../../packages/dsh-smart-assistant/src/roster.ts) 仅暴露内部服务，未向外部伴生包（Companion Bundle）暴露可文档化、可复用的安全策略、蓝图包来源或核验扩展点。

### 墙 2：外部 MCP / 工具生态与三档物理隔离断裂（个人助手最高频定制面）

- `vendor/dsh` 在 `web-app` 层已经内置 [`dsh-mcp-manager`](../../../vendor/dsh/packages/mcp/mcp-manager/README.md)，支持 Settings 运行时增删 MCP server、`${credential:REF}` 零明文凭据以及插件通过 `ctx.mcpManager.register()` 注册。但该包文档明确声明：**“the manager governs the global plane only”**（只管全局宿主平面，按设计不按单个 Agent Preset 挂载）。
- 因此，任意用户或伴生插件挂入的 MCP 工具或全局工具插件，在当前架构下会穿透进入**全部三档（含断网的 `cabinet-sealed`）**：
  - [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L65) 仅硬编码了 1 个特定 MCP 工具禁用项 `UNSAFE_MCP_TOOLS`（`mcp__playwright-mcp__browser_run_code_unsafe`）；
  - [`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L41) 仅硬编码 `UNTRUSTED_PRODUCER_TOOLS = new Set(['web_search', 'web_fetch'])`——外部邮件/IM/日历/Notion 工具读进内容不会触发 `untrustedInput` 染色；
  - [`capabilities.ts`](../../../packages/dsh-smart-assistant/src/core/roster/capabilities.ts#L49-L102) 的 `HOST_OWN_TOOLS` 与 `RESTRICTABLE_NATIVE_TOOLS_BY_TIER` 均是静态枚举，无法覆盖 MCP 与外部伴生工具的档位可见性与动作风险分级。

### 墙 3：多处业务形态被枚举或代码写死，跨领域定制被迫破核

| 定制维度 | 当前源码写死位置 | 对长期定制的约束 |
|---|---|---|
| 物理档位枚举 | [`types.ts`](../../../packages/dsh-smart-assistant/src/core/roster/types.ts#L10-L17)（`CABINET_PRESET_IDS`）· [`service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts#L93-L95)（`isCabinetPreset`）· Gate 4 [`architecture-boundary.ts`](../../../checks/gates/architecture-boundary.ts#L225-L252) | 仅允许字面量 `cabinet-general` / `cabinet-external` / `cabinet-sealed`；自定义如“隔离沙箱代码档”必须改纯核、宿主与门禁 |
| 组织拓扑 | [`pack.ts`](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L222-L224) | 硬校验 `topology === 'hub-and-spoke'` |
| Routine 触发器 | [`routines.ts`](../../../packages/dsh-smart-assistant/src/core/roster/routines.ts#L29) | 硬编码 `schedule` \| `desk-inbox` \| `manual`，未对接 `dsh-webhook` 等外部事件源 |
| 交付物核验器 | [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L386-L491) | `verify_deliverable` 内置逻辑聚焦决策备忘录结构、算术与引文；法务合同/投研/代码等新领域无法外插确定性核验器 |
| 客户端槽位装配 | [`src/client/index.ts`](../../../packages/dsh-smart-assistant/src/client/index.ts#L97-L120) | 15 个注册函数直接静态装配，缺少面向外部伴生客户端插件的槽位/主题复用示范契约 |

### 墙 4：Fresh Agent 面临的“隐性知识税”与误导风险

1. **工具知识四处手抄，违背多重消费**：一个工具是否属于宿主、在哪个档位可见、是否触发写/搜索/外网/不可信污点，目前分散在 [`cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml)、[`capabilities.ts`](../../../packages/dsh-smart-assistant/src/core/roster/capabilities.ts#L49-L102)、[`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L59-L65)、[`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L41-L44) 与 [`architecture-boundary.ts`](../../../checks/gates/architecture-boundary.ts#L229-L252)（Gate 4）。改一处极其容易漏掉其余几处。
2. **模型可见行为话术散落 5 处**：
   - `cordis.patch.yml` 三档 `persona.config.prefix`（及 `headless.patch.yml` 镜像）；
   - [`snapshot.ts`](../../../packages/dsh-smart-assistant/src/core/brain/snapshot.ts#L116-L123) 直接硬编码了“客厅多事项分流话术”（要求调用 `cabinet_open_matter`、不暴露 `mtr-`/`dsp-`、导流至 Matter Card）；
   - `advisors/<id>/SOUL.md`；
   - `presets/assistant/skills/*/SKILL.md`；
   - 宿主工具 `description`（如 `verify-tool.ts`、`brain-hooks.ts`、`roster-bridge.ts`）。
   Fresh Agent 若只看 `packs/` 与 `cordis.patch.yml`，极难察觉 `snapshot.ts` 第 121–123 行藏着强产品交互策略；同理，`formatPeerDirectoryLine` 在 [`snapshot.ts`](../../../packages/dsh-smart-assistant/src/core/brain/snapshot.ts#L50-L52) 对 `whenToConsult` 超过 **28 字**做静默截断，若不看源码或 [`cognitive-procedural-map.md`](../../../docs/reference/cognitive-procedural-map.md#L41) 很容易写超。
3. **“Schema 合法但实际空转”的伪生效字段**：[`cognitive-procedural-map.md`](../../../docs/reference/cognitive-procedural-map.md#L42-L52) 已诚实披露，`seat.routing.cannotHandle`、`seat.routing.typicalOutputs`、`capabilities.modelProfile.modelHint`、`seat.suggestedRhythm`、`pack.organization.groups` 五组字段通过校验却**既不进模型提示词也不驱动运行流程**。对 Fresh Agent 而言，“写进了 YAML 且校验全绿，运行却毫无效果”是典型直觉陷阱。

### 墙 5：缺少源码派生的全景图谱与动态自省对照

- 对比 `vendor/dsh` 自身的 `tool-catalog` / `config-catalog` / `capability-seams` / `event-producer-consumer` 自动生成体系，本仓目前只有面向运行态/Pack 实例的 `cabinet:inspect` / `cabinet:preview-prompt` 和 `/cabinet-diagnostics`（[`diagnostics-command.ts`](../../../packages/dsh-smart-assistant/src/host/diagnostics-command.ts)），尚无**从仓库源码自动派生且受新鲜度门禁保护的《定制面图谱》**（一张表同时呈现全部插件入口、真实 Prompt 消费者、工具×档位×风险矩阵、Client 槽位与 Vendor Override 影响面）。

---

## 三、`vendor/dsh` 原生能力与 `~/deepseek-harness/_digested/` 方法论对齐 `[源码实证]` `[消化语料]`

DSH 本身已经把“怎么让 Fresh Agent 快速理解并扩展一个系统”做成了系统语法，本仓无需重造轮子，只需要把 DSH 已经提供但本仓尚未充分消费的原生能力接进来：

| 机制 / 语料来源 | 原生事实（核对出处） | 对本仓定制框架的直接可用性 |
|---|---|---|
| **有序 Patch 数组** | [`vendor/dsh/packages/util/package-manifest/src/types.ts`](../../../vendor/dsh/packages/util/package-manifest/src/types.ts#L71-L78)：`DshBundleManifest.patch: string \| string[]` 原生支持按序叠层 | 可直接将 [`cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 逻辑拆分为“底座安全/能力层”与“高管零干扰外壳层”，终端默认体验不变，开发者可按需替换或叠加 Overlay |
| **MCP Fleet + 零明文凭据** | [`vendor/dsh/packages/mcp/mcp-manager/README.md`](../../../vendor/dsh/packages/mcp/mcp-manager/README.md#L30-L105)：支持 `${credential:REF}` 模板、Settings 热更新、`ctx.mcpManager.register()` 绑定插件生命周期（仅 Global 平面） | 用本仓 `agent.ctx.tools.restrict()` + Lite-IFC 策略层接管 MCP 工具的**分档可见性与污点/审批**，即可零重复造轮子地安全引入上千 MCP 工具 |
| **工具裁剪与审批原语** | `agent.ctx.tools.restrict()`（已在本仓 [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L107-L145) 验证覆盖 Global + Preset 继承层）、`ctx.tools.guard()`、`ctx.approval` | 同一套机制天然能把“全局 MCP 工具对 `cabinet-sealed` 隐身”“外部动作前经 `ctx.approval` 弹窗确认”做成声明式策略，无需改造 DSH Loop |
| **外部事件触发与运行时自省** | [`vendor/dsh/packages/experimental/webhook/README.md`](../../../vendor/dsh/packages/experimental/webhook/README.md)（`ctx.webhookRuntime`）；[`tool-cordis/README.md`](../../../vendor/dsh/packages/extensions/tool-cordis/README.md)（`cordis_inspect_list/query`）；[`extension-cookbook.md`](../../../vendor/dsh/docs/cookbook/extension-cookbook.md) | Coding Agent 写伴生扩展时可直接复用 DSH `ctx.tools` / `ctx.commands` / `ctx.webhookRuntime` / `ctx.slots`（`tool.call.toolview`） |
| **Readable Harness 思想** | `~/deepseek-harness/_digested/harness-idea/02-legibility.md`、`04-participation-paths.md`、`05-dynamic-legibility.md` | 1) **知识外置与多重消费**：一份单源声明同时喂给运行时、校验器、自动生成图谱与门禁；2) **参与阶梯（Participation Ladder）**：按修改半径提供低摩擦阶梯（数据 → Overlay → MCP+策略 → 伴生插件 → 内核）；3) **负知识显性化** |
| **插件演化纪律** | `~/deepseek-harness/_faq_on_digested/07_borrowing-dsh-harness-idea/answer.md`、`08_plugin-seam-maturity/answer.md`、`24_plugin-publishing-and-data/answer.md`、`26_harness-distribution/answer.md` | 1) Bundle（`dsh.bundle.patch`）是唯一安装启用单元，运行态数据绝不回写包目录；2) **不要在没有第二消费者前把树拆碎或预造空壳 Seam**；3) 按 `FAQ 07`：每多一份手写文档就多一笔维护税，应尽量由源码生成 + 新鲜度门禁验证 |

---

## 四、外部标杆对照：xAI Grok Bot / Meta Muse / OpenAI Dots `[外部公开资料]`

三者均为常驻型个人代理产品，去掉云托管与硬件叙事后，其**定制抽象与安全边界**对本仓仍有明确参照价值：

| 维度 | xAI Grok Bot | Meta Muse（Sentinel） | OpenAI Dots | 本仓可吸收的精髓（结合 DSH 落地） |
|---|---|---|---|---|
| **定制封装单位** | **Template 配方**：打包 `Memories + Skills + Routines + Integrations`，明确剥离私密登录态、密钥与历史会话 | **Core + Custom Connectors**：本地/云模型 + 标准化连接器生态 | **Universal Plugin 包**：`SKILL.md` + references + MCP Servers + Lifecycle Hooks | 将本仓的 `Pack` 与 `export-seat` 从「Memories + Skills + Routines」补齐第 4 块 **Recommended Integrations（推荐 MCP + 配套 ToolPolicy，导出剥离真实凭据）** |
| **凭据与行动权威分离** | 模板不带真实凭据；依赖读写策略限制自动化 Routine 越权 | **Sentinel 核心哲学「Computation ≠ Authority to Act」**：Agent 永不触碰明文密码/Token，Auth Daemon 仅在策略/审批通过后代理注入 | **Proactive Research vs Action Gate**：后台自主调研只用只读工具，状态变更/外发过人工审批门 | 与 DSH `${credential:REF}` + `tools/pre-execute` + `ctx.approval` 天生同构：把 Lite-IFC 从“路径与跨席围栏”升维为**通用动作风险阶梯（`read` / `local-draft` / `external-approval` / `deny`）** |
| **渐进沉淀路径** | 最佳实践：先手动对话跑通 → 固化为可复用 Skill → 成熟后挂载定时 Routine | 极简目标委托，并行派发子任务，高危动作弹交互卡片拍板 | `SKILL.md` 元数据按需渐进加载，复杂逻辑放随包脚本/MCP | 本仓 V6 已有 `propose_skill`，可在面向开发者的定制链中进一步打通“对话验证 → 固化 Skill/Pack → 接 MCP+策略 → 挂 Routine”路径 |
| **坚决不照搬的部分** | 每用户单共享云电脑（弱于本仓三档物理隔离） | 全量 Linux VM + 浏览器流媒体重运行时（违背本仓轻量桌面与零重外部进程定位） | 全托管云端沙箱实例与专有闭源连接器市场 | 坚守本仓既有物理三档隔离、本地文件脑与零外置重底座路线 |

---

## 五、既有架构护栏与否决禁区对账 `[源码实证]`

任何定制框架演进不得触碰本仓已用血泪和门禁锁死的红线：

1. **`vendor/dsh` 绝对只读铁律**：全部扩展必须只用 `vendor/dsh` 公开 API 与 `cordis.patch.yml` 组合能力，严禁修改子模块内任何文件（[policy.md](../../../docs/policy.md#L30)）。
2. **禁止 V1 外置重底座与第三方重包**：不引入外置记忆数据库/编排服务（[V1 否决 Note](../../../notes/rejected/architecture/2026-11-27-v1-pivot.md)），核心闭合不引入社区重型第三方插件，极干净独立外挂仅走独立 Overlay（[第三方组装否决 Note](../../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)）。
3. **禁止为了抽象而造“假接缝”**：[单包目录接缝 Note](../../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md) 已用实证证明，未出现真实消费者前提前拆包或造双层契约只会制造 pass-through 维护税。**扩展位必须严格克制、优先“自吃狗粮”（本仓自身功能即第一消费者），并在设计期配合真实 Reference 样本实证。**
4. **维持核心零示范席位硬编码与原生 `ui-sidebar` 保留**：Gate 01 与 Gate 03 继续无条件成立。
5. **留意 [`triggers.md`](../../triggers.md#L21) 的上游演化判据**：自研域（`knowledge`/`growth`/`brain`）随 `pnpm sync-dsh` 重评；外壳裁剪与底座切缝后，可更顺畅地将成熟能力交还给 DSH 原生演进。
