---
topic: 幕僚显性化与可定制架构（DSH 原生优先：组织、能力、技能、知识库与蓝图包）
intent: 基于本仓源码与 vendor/dsh 原生能力的全面一手盘点，提出最大化复用 DSH 原生原语、最小化自造轮子的幕僚显性化与可定制方案供评审
---

# 幕僚显性化与可定制架构调研报告（DSH-First）

> **核心原则**：**一切先查 `vendor/dsh` 原生能力，能直接用 DSH 原语的绝不自造轮子；本仓只写 DSH 真正没有的极薄业务与安全契约层**（三档物理隔离天花板、幕僚蓝图/路由组织、Lite-IFC 密级污点与确定性核验）。
>
> **结论先行**：当前仓库在三档安全隔离、多事项专事与确定性核验上已经很稳，但一名幕僚的声明割裂在 6 个隐式位置，且**大量已经存在于 `vendor/dsh`（`dsh-v0.2.1-rc.5`）的原生定制原语尚未启用**（`agent.ctx.skills.registerProvider`、`agent.ctx.tools.restrict`、`skill-office` 的 `references/` 渐进披露、`dsh-mcp-resources`、`agent/request` 模型覆写、`dsh-settings`/`config-editor` 等）。沿着「**DSH 原生原语承重 + 文件目录显性声明 + 三档安全作天花板**」这条线演进，无需改动 `vendor/dsh` 一行代码，也不必自建重型引擎或重型 UI，就能让本仓把「幕僚如何组织、每人能力怎么定义、每人知识库怎么挂」彻底显性化。

---

## 一、现状解剖：为什么目前“看不见幕僚如何组织、能力定义与知识库”

### 1.1 一名幕僚目前被拆散在 6 个位置

以默认示范席位 `finance`（财务与数据官）为例，其完整定义目前分散在 6 处互不引用的文件与代码分支里：

| 关注面 | 当前落点（一手源码） | 问题 |
|---|---|---|
| **身份与扁平拓扑** | `packages/dsh-smart-assistant/seeds/default-showcase/cabinet.yaml` · `packages/cabinet-core/src/roster/types.ts:33-64` | 单一平铺 YAML，`canConsult` 仅存裸 ID 字符串数组 |
| **物理工具档位 & 档位提示** | `packages/dsh-smart-assistant/cordis.patch.yml:24-307` | 3 个静态 DSH Preset，含大段英文 `persona.prefix` 与插件清单 |
| **宿主工具 & 推理档位** | `src/host/verify-tool.ts:51-518` · `src/host/brain-hooks.ts:219-417` · `src/host/roster-bridge.ts:496-670` | 硬编码 `if (seat.preset === 'cabinet-sealed')` 挂 `cabinet_calc`、`if (primary)` 强锁 `reasoningEffort: 'low'` |
| **人格与调度规则** | `seeds/default-showcase/advisors/<id>/SOUL.md` · `packages/cabinet-core/src/brain/snapshot.ts:47-151` | `SOUL.md` 仅 8–9 行散文（主理人靠手写散文记手下是谁）；`snapshot.ts:91-98` 在 TS 里硬拼 Lobby/Matter 规则 |
| **技能目录** | `packages/dsh-smart-assistant/presets/assistant/skills/*/SKILL.md`（13 个扁平目录） | 3 个 Preset 在 `cordis.patch.yml` 挂了**完全相同的全局目录**；`seat.skills` 只在系统提示里渲染一行建议文本（`snapshot.ts:105-107`） |
| **例程与外部资料目录** | `seeds/default-showcase/shared/routines.json:1-44` · `SeatSpec.authorizedDirs` | `routines.json` 在共享文件里硬写 `"seatId": "finance"`；外部资料只是裸绝对路径 `{ path, mode }` |

### 1.2 盘点出的 6 大真实盲区

1. **组织拓扑隐式且对模型失明**：`snapshot.ts:102-104` 只给主理人注入 `- Delegatable Peer Seats: secretary, research, finance`，**没有注入每个同伴的职责、能否上网、密级或知识范围**；且 UI/API 新建或克隆席位（`src/host/routes/state-and-seat.ts:328-416`）**不会**自动将其接入主理人的 `canConsult`，导致新幕僚建完主理人根本派不动。
2. **能力定义过粗且未用上 DSH 原生作用域裁剪**：工具仅靠 3 选 1 枚举 + 宿主硬编码 `if (preset === ...)`，从未调用 DSH 原生 `agent.ctx.tools.restrict()`，无法在同一安全档位内按席位做只读裁剪、关掉不需要的 `schedule`/`goal`、开放离线 `cabinet_calc` 或声明个体推理档位。
3. **技能池全员混装**：13 个技能对三档全员曝光（`cabinet-sealed` 也能看见需要 `schedule_create` 的 `morning-brief` 与 `session-recall`），`seat.skills` 未接入 DSH 原生作用域 `ctx.skills.registerProvider`，且在 `cabinet-panel.ts:29` 的 `SeatDraft` 中完全不可见不可编辑。
4. **「知识库」一等抽象缺失且现有替代品全部错位**：
   - `MEMORY.md` 是动态状态记忆（硬限 200 行 / 25 KB，`memory-guard.ts:13-14`），绝不适合装制度手册、合同范本或行业参考库；
   - `advisors/<id>/topics/*.md` 存在运行态断链：`brain-hooks.ts:461-466` 调用 `buildFrozenPromptSnapshot` 时**从未传 `queryHint`**，`snapshot.ts:118` 永远只拿 `displayName + roleSummary` 在首轮冻结时静态召回一次，运行时完全不随提问检索，且克隆时被剥离；
   - `authorizedDirs` 只是裸本机绝对路径，无用途/密级标签，且 `service.ts:494-497` 把**所有席位的全部 `authorizedDirs`** 一刀切标为 `confidentialRead` 污点根，挂一份公开参考资料也会误触发跨外联机密审批卡。
5. **蓝图与运行态实例断层**：`bootstrapCabinetHome`（`seed.ts:41-128`）只做“缺文件就拷”，导致：① 包升级的新模板/新建议技能永远到不了已有用户；② 用户删除某示范席位后，重启反而把 `advisors/<oldId>/{SOUL,MEMORY}.md` 又拷回来了；③ 编辑 `SOUL.md` 或席位属性（`brain-routes.ts:87-90` / `state-and-seat.ts:482-528`）未刷新活会话 `frozenSnapshots`，改完不生效。
6. **客户端逻辑行预算已逼近红线**：实测 `packages/dsh-smart-assistant/src/client/` 逻辑 TS 为 **2,691 / 3,000 行**（距 Gate 7b 2,700 预警仅余 **9 行**）。这客观决定了：**绝不能在 `src/client/` 自造重型可视化定制 IDE，必须最大化借力 DSH 原生 UI + 文件声明 + CLI 工具链**。

---

## 二、`vendor/dsh` 原生能力全景审计（借力什么 · 不造什么 · 为什么不直接用某些实验包）

对钉住的 `vendor/dsh`（`dsh-v0.2.1-rc.5`）核心与实验包做一手源码核查，逐项明确「**直接用 DSH 原生**」「**仅借范式、不直接挂载**」「**DSH 确实空白、须由本仓极薄补齐**」三条边界：

### 2.1 可以直接复用、无需自造轮子的 DSH 原生能力（9 项）

| 定制需求 | DSH 原生机制（精确源码路径与符号） | 怎么直接借力（消灭自造轮子） |
|---|---|---|
| **1. 按席位隔离技能 + 热刷新** | `@deepseek-ai/dsh-skill`（`vendor/dsh/packages/skill/skill/src/index.ts`：`ScopedLayers<SkillLayer>`、`ctx.skills.register()`、`ctx.skills.registerProvider()`）+ `dsh-skill-filesystem` + `dsh-tool-skill` | `tool-skill` 天然按 `scope: agent` 生成 `<available_skills>`。**不用自造技能系统**：在 `agent/created` 时通过 **`agent.ctx.skills.registerProvider(...)`** 按该席位声明过滤共享技能 + 挂载该席专属 `advisors/<id>/skills/` 目录即可实现真隔离（注意 `ScopedLayers` 子层只能增/覆盖不能删上层，故 Preset 级 `skill-filesystem` 仅留最小全档基座或交由宿主统一提供） |
| **2. 技能自带参考手册/模板（轻量领域知识）** | `@deepseek-ai/dsh-skill-office`（`vendor/dsh/packages/skill/skill-office/src/index.ts:72-94`：`resourceBase: { kind: 'directory', path }`）+ `dsh-skill-filesystem` 规范（`references/`、`assets/`） | **DSH 官方示范了渐进式知识挂载**：与特定工作流紧绑定的小型参考手册、口径表、表单模板，直接放进 `skills/<name>/references/`，由 DSH 原生 `skill` 工具 + `read` 按需加载，**连新工具都不用写** |
| **3. Web 端技能调用与原文预览** | `@deepseek-ai/dsh-client-ui-skill`（`vendor/dsh/packages/client/ui-skill/README.zh.md`） | 已在 `web-app` 内置！一旦走原生 `agent.ctx.skills`，用户直接在输入框敲 `/skill` 就能自动补全该席位可见技能、展开 `Instructions` 卡片、点击直接用右栏原生预览 `SKILL.md`——**客户端 0 新增代码** |
| **4. 按席位细粒度裁剪工具（真隐藏 Schema + 拦截执行）** | `@deepseek-ai/dsh-tools`（`vendor/dsh/packages/core/tools/src/index.ts`：`ToolRuntime.view(scope)`、`agent.ctx.tools.restrict({ allow?, deny? })`、`agent.ctx.tools.register()`、`ctx.tools.guard()`） | **不用自造动态 Preset 或第二套权限引擎**：保留 3 档静态 Preset 作为不可逾越的安全天花板（守住 Gate 4），在 `agent/created` 调 **`agent.ctx.tools.restrict({ deny })`** 向下真隐藏工具（如把某席设为只读 `deny: ['write', 'edit']`，或关闭 `schedule_create`/`goal`） |
| **5. 按席位/子代理指定模型与推理档位** | `@deepseek-ai/dsh-agent`（`vendor/dsh/packages/core/agent/src/runtime-types.ts`：`'agent/request'` waterfall）+ `dsh-subagent`（`vendor/dsh/packages/subagent/subagent/src/types.ts`：`startActivation.request.agentOptions`） | 直接用原生 `'agent/request'` 与 `agentOptions` 泛化席位 `modelProfile`（`provider / model / reasoningEffort / maxTokens`），保留用户显式选模最高优先级，**不破坏 Prompt Cache** |
| **6. 外接企业外部工具与远程知识库（Notion/Confluence/飞书/RAG）** | `@deepseek-ai/dsh-mcp-client` + `@deepseek-ai/dsh-mcp-resources`（`vendor/dsh/packages/bundle/base/cordis.patch.yml:492-493` **已在 `base` 默认挂载 `mcp-resources`！**） | **绝不自造外部知识库连接器！** 只要给非断网席位/作用域配置原生 `dsh-mcp-client`，DSH 原生自动提供 `list_mcp_resources` / `read_mcp_resource` 与按作用域隔离的 MCP 工具，零外部依赖代码（`cabinet-sealed` 物理禁止外联 MCP） |
| **7. 纯文本知识库检索、用户点名引用与右栏预览** | `@deepseek-ai/dsh-tool-fs-search`（ripgrep `glob`/`grep`，`vendor/dsh/packages/fs/tool-fs-search/src/index.ts`）+ `dsh-file-reference-local` + `dsh-client-ui-reference`（`@文件` / `@目录/` / `@会话`）+ `dsh-client-ui-sidebar-documentpreview` + `dsh-office-to-pdf` | 本地 Markdown/TXT 知识库**优先直接复用原生 `grep`/`glob`/`read` + `@file` 补全 + 右栏原生文档预览**，绝不自造客户端文档阅读器或第二套 `@` 引用语法 |
| **8. 目录触及自动发现局部指引** | `@deepseek-ai/dsh-agent-instructions`（`vendor/dsh/packages/context/agent-instructions/src/config.ts:18-35`：`instructionFileCandidates`、`projectRootMarkers`、`tools/result` touch 驱动） | 模型一旦 `read` 深入某个知识库子目录，可复用原生 `agent-instructions` 的按需触及发现机制自动注入该子目录的使用口径（如 `README`/`GUIDE` 候选，须注意与 `.cabinet-desk` 边界配合） |
| **9. 全局插件配置与热重载持久化** | `@deepseek-ai/dsh-settings` + `@deepseek-ai/dsh-config-editor`（`vendor/dsh/packages/bundle/base/cordis.patch.yml:105-111`，Cordis `Schema` `.volatile()` 写回 profile patch） | 包级配置（默认激活蓝图 `activePack`、`dataDir`、`deskDir`、知识库可选索引开关）直接声明在 `cabinet-host` 的 **Cordis `Config` Schema** 中，融入 DSH 原生配置持久化与 HMR，**绝不另造全局 `config.json`** |

### 2.2 特别核查：为什么不能直接拿 `vendor/dsh/packages/experimental/agent-team` 替代本仓幕僚团？

`vendor/dsh` 内确实存在实验性多代理套件 `@deepseek-ai/dsh-experimental-agent-team` + `tool-agent-team` + `client-ui-agent-team`（`vendor/dsh/packages/experimental/agent-team/README.zh.md` & `src/types.ts`），经一手源码核实，它与本仓「可定制桌面幕僚团」存在 4 处根本定位差异：

1. **实验包不在发布闭包**：位于 `packages/experimental/`，无稳定性承诺，直接引入核心 `cordis.patch.yml` 违背 Gate 8；
2. **无物理工具隔离与密级围栏**：其 README 明确注明「单进程、共享 checkout、write scope 仅作提示」，无法实现本仓「外联公网 vs 离线内密」致命三要素物理拆散（Gate 4）；
3. **扁平不可变临时 roster**：成员只能在单次 Lead 会话中由模型动态 spawn，**不支持预声明编队、不可重命名、不可删除、不可复用名字**；
4. **依附单个 Lead 会话**：成员是 Lead 下的 child，不具备各自独立的常驻根会话、独立原生定时日程（`ctx.schedule`）与 1v1 常驻入口。

**应吸收的 DSH 原生范式**：本仓已采用的「常驻席位 = 原生根会话 + 专事并行 = 原生 `ctx.subagents.startActivation({ provider: 'spawn', agentPreset, agentOptions })`」仍是唯一正确底座；同时可向 `agent-team` 借鉴 **Session Projection（`SessionProjectionMap`）推送只读视图** 与 **runtime-context 身份声明** 的 DSH 原生模式。

### 2.3 DSH 原生确实没有、本仓真正需要补齐的最小薄层（仅 4 件事）

扣除上述全部原生复用后，本仓**真正值得写代码**的只有 4 块高价值深模块（全部零第三方重包）：

1. **自包含幕僚蓝图与组织路由层（`cabinet-core/roster/`）**：把分散的定义收拢为 `packs/<id>/` + `advisors/<id>/seat.yaml`，编译出结构化 `RosterDirectory` 注入主理人冻结头 + `.pack-lock.json` 防删席复生与 3-way 升级保护。
2. **安全天花板与能力编译层（`cabinet-core/roster/capabilities.ts`）**：校验 `seat.yaml` 不越过三档物理安全上限，把声明翻译成宿主对 DSH 原生 `tools.restrict` / `tools.register` / `skills.registerProvider` / `'agent/request'` 的调用。
3. **IFC 感知的知识集合契约与（按需）办公文档检索引擎（`cabinet-core/knowledge/`）**：补齐 DSH 没有的「知识库密级（`public/internal/confidential`）与可信度（`curated/external-untrusted`）元数据 → Lite-IFC 精准污点控制」，并在用户确实需要检索本地 PDF/DOCX/XLSX（`ripgrep` 搜不了二进制办公文档）时，复用本仓已有 `document-reader.ts` + `tokenizeLexical` + Node 内置 `node:sqlite` FTS5 缓存补齐。
4. **Repo 显性化入口与校验/透视 CLI（`docs/guides/customization.md` + `pnpm cabinet:validate / inspect`）**：让人类维护者与 AI Agent 30 秒看清整个幕僚团结构与定制边界，同时把客户端变更严格压在 Gate 7b 3,000 行上限内。

---

## 三、外部规范交叉参考（仅吸收与 DSH 契合的声明惯例）

| 参考来源 | 吸收的极简惯例（与 DSH 原生完全兼容） | 明确舍弃的重东西 |
|---|---|---|
| **Agent Skills (`agentskills.io`) & Claude Code Subagents (`.claude/agents/*.md`)** | ① 目录即自包含单元；② 每个角色必写显性路由信号（`whenToConsult` 对应 `description`）；③ 工具声明采用「白/黑名单向下裁剪」；④ `SKILL.md` + `references/` 三层渐进披露 | 舍弃任意 Shell `hooks`（破坏无 Shell 物理隔离） |
| **OpenClaw Workspaces** | `SOUL.md`（人设） / `skills/`（方法论） / `knowledge/`（静态参考） / `MEMORY.md`（动态记忆）四分目录心智 | 舍弃独立多进程网关与频道路由 |
| **CrewAI `knowledge_sources`** | 仅吸收「编队共享库 vs 席位专属库」两级作用域划分 | 舍弃 Python 代码绑定与内嵌 Qdrant 向量库 |
| **Local-First Markdown Vault + SQLite FTS5** | Memory（状态性/小体量热块）vs Knowledge（客观/文档型/渐进检索）严格分界；文件为唯一正本，SQLite FTS5 仅作可删可重建派生缓存 | 舍弃外置 Python/Embedding 守护进程（严守 V1 否决红线） |

---

## 四、推荐深度抽象方案：DSH-First 四轴显性化设计

```mermaid
flowchart TB
    subgraph Blueprint["1. 显性蓝图包（Repo / 分发包内纯数据，0 运行时硬编码）"]
        Pack["packs/executive-cabinet/\npack.yaml（组织与分组）\nshared/{MEMORY.template.md, knowledge/}\nadvisors/<id>/{seat.yaml, SOUL.md, skills/, knowledge/}"]
        Curated["presets/assistant/skills/\n（DSH 标准 SKILL.md + references/，纯英文）"]
    end

    subgraph Runtime["2. 运行态用户实例（<cabinetHome>/，用户主权）"]
        Lock[".pack-lock.json（防删席复生 + 3-way 升级比对）"]
        State["cabinet.yaml（运行态索引、sessionId、覆写）+ advisors/<id>/"]
        KBCache["可选派生缓存 dshCachePath('cabinet','kb-index.db')\n（仅需搜 PDF/Office 时启，node:sqlite FTS5）"]
    end

    subgraph Core["3. cabinet-core 极薄纯核（0 @deepseek-ai/*）"]
        Comp["Pack & Roster Compiler\n（校验 + 生成结构化 RosterDirectory）"]
        Cap["Capability Resolver\n（3 档天花板校验 → 生成原生裁剪指令）"]
        KB["Knowledge & IFC Resolver\n（密级/可信度过滤 + 可选 FTS5 召回）"]
    end

    subgraph DSHNative["4. DSH 原生原语承重层（vendor/dsh 只读复用）"]
        N1["agentPreset（3 档物理安全天花板）"]
        N2["agent.ctx.tools.restrict / register + ctx.tools.guard"]
        N3["agent.ctx.skills.registerProvider → 原生 /skill & ui-skill"]
        N4["agent/request & startActivation.agentOptions（模型/深度档位）"]
        N5["tool-fs-search(grep/glob) + ui-reference(@file) + ui-sidebar-documentpreview"]
        N6["dsh-mcp-client + dsh-mcp-resources（外接企业工具/知识库）"]
        N7["Cordis Config Schema / dsh-settings（全局配置持久化）"]
    end

    Blueprint -->|"首次引导 / opt-in 同步"| Runtime
    Runtime --> Core
    Curated --> Core
    Comp -->|"cabinet:brain 冻结头"| DSHNative
    Cap --> N1 & N2 & N3 & N4
    KB --> N5 & N6
    KB -.->|"仅本地 PDF/Office 检索时"| KBCache
```

---

### 轴 1：幕僚如何组织——自包含蓝图包（`packs/`）+ 单席目录（`advisors/<id>/`）

#### 1.1 一眼看清的目录契约（蓝图层与运行态层同构）

把隐藏的 `packages/dsh-smart-assistant/seeds/default-showcase/` 升格为显性蓝图目录 `packages/dsh-smart-assistant/packs/executive-cabinet/`（随包分发，零运行时硬编码，过 Gate 1 & Gate 12）：

```text
packages/dsh-smart-assistant/packs/executive-cabinet/
├── pack.yaml                     # 编队元信息、组织拓扑与分组、默认接入策略
├── USER.template.md              # 主人画像起步模板
├── desk/README.md
├── shared/
│   ├── MEMORY.template.md        # 跨席动态共识模板
│   └── knowledge/                # 【显性】编队共享静态参考库（含 index.yaml 密级元数据）
└── advisors/
    ├── chief/                    # 【单席自包含】打开一个目录就能看清一个人的全部
    │   ├── seat.yaml             # 身份、路由契约、安全档位、能力裁剪、技能、知识挂载、专属例程
    │   ├── SOUL.md               # 角色宪章与沟通气质（不再手写同伴花名册）
    │   ├── MEMORY.template.md    # 初始个人记忆模板
    │   ├── skills/               # 【可选】该席专属 DSH 标准 SKILL.md（可自带 references/）
    │   └── knowledge/            # 【可选】该席专属参考资料库
    ├── secretary/ ...
    ├── research/ ...
    └── finance/ ...
```

#### 1.2 显性组织拓扑与自动花名册注入

- **`pack.yaml`** 显式声明 `organization`（`topology: hub-and-spoke`、`primarySeatId`、视觉/语义 `groups`、`autoConnectNewSeatsToPrimary: true`）。
- **`advisors/<id>/seat.yaml`** 显式声明 **`routing`**（`whenToConsult`、`cannotHandle`、`typicalOutputs`）与**专属 `routines`**（不再在 `shared/routines.json` 硬写脆弱的 `"seatId": "finance"`）。
- **自动编译进主理人冻结头（消灭组织失明）**：`buildFrozenPromptSnapshot` 根据 `canConsult` 自动从目标席位的 `seat.yaml` 渲染结构化 `## Delegatable Peer Roster`（含显示名、安全档位、密级、`whenToConsult`、知识库摘要），主理人再也不用靠 `chief/SOUL.md` 硬写散文猜手下；用户新建 `legal` 席位并填好 `whenToConsult` 后自动接入拓扑、立即可派单！
- **向后兼容 V2 实例**：若运行态 `<cabinetHome>/advisors/<id>/seat.yaml` 存在则优先读之，`<cabinetHome>/cabinet.yaml` 仅管运行态索引与 `currentSessionId`；对老用户无 `seat.yaml` 的旧 `cabinet.yaml`（`schemaVersion: 1`）100% 向下兼容。

---

### 轴 2：每个人的能力定义——「3 档物理天花板 + DSH 原生作用域裁剪」

绝不废除三档静态 Preset（守住 Gate 4 致命三要素物理拆散），也不手写第二套权限引擎；而是把 `seat.yaml` 的 `capabilities` 字段**1:1 映射到 DSH 原生作用域 API**：

```yaml
# advisors/finance/seat.yaml（能力段示例）
capabilities:
  tier: cabinet-sealed            # Layer 1: DSH 原生 agentPreset（物理安全天花板，不可突破）
  clearance: confidential         # Lite-IFC 密级上限（external 强制 internal）
  tools:
    # 宿主安全工具按声明挂载（解耦对 preset 的硬编码）
    calc: true                    # cabinet_calc（general/sealed 均可安全开启）
    documentReader: true          # read_document
    deliverableVerify: true       # verify_deliverable
    sessionRecall: false          # 仅 general（external 硬禁）
    dispatch: false               # 仅 general
    # Layer 2: 直接映射 DSH 原生 agent.ctx.tools.restrict({ deny })！
    fsMode: read-write            # read-only → restrict({ deny: ['write', 'edit'] })
    disableNativeTools: []        # 可按席向下隐藏继承自 Preset 的任意原生工具（如 tool-schedule/goal）
  skills:
    # 直接映射 DSH 原生 agent.ctx.skills.registerProvider(...)（连 Web /skill 与右栏预览都自动隔离！）
    mode: scoped                  # scoped（仅共享白名单 + 本席 ./skills）| all
    shared: [project-economics, finance-compliance, work-delivery, workspace-discovery]
  modelProfile:
    # 直接映射 DSH 原生 'agent/request' + startActivation.request.agentOptions
    reasoningEffort: high         # low | medium | high | inherit（尊重用户显式选模/深想）
    modelHint: inherit
  mcpServers: []                  # 可选引用 DSH 原生 dsh-mcp-client 服务器名（cabinet-sealed 物理禁止外联 MCP）
```

**关键防呆（静态编译期校验）**：
- `SKILL.md` frontmatter 可选在标准 `metadata` 下标注 `requires-tools` / `tiers`（100% 兼容 Gate 16 纯英文校验）；若某席位声明了依赖 `schedule_create` 的技能却在 `cabinet-sealed` 档位下，加载与 `pnpm cabinet:validate` 直接报错，彻底杜绝工具幻觉。
- 所有绑定（`tools.restrict`、`skills.registerProvider`、`'agent/request'`）统一挂在 `agent/created` 钩子上，**同时自动覆盖常驻根会话与 `cabinet_ask` 预绑定派生子代理**！

---

### 轴 3：每个人的知识库——「三层 DSH-First 渐进挂载 + Lite-IFC 精细污点」

避免“一上来就自造一套大而全的 RAG 引擎”，按实际文档形态与规模分为 **3 层，前两层 100% 复用 DSH 原生能力**：

#### 3.1 Memory vs. Knowledge 清晰分界
- **Memory（状态性/主观/≤200 行）**：继续留在 `USER.md`、`shared/MEMORY.md`、`advisors/<id>/MEMORY.md`、`commitments.md`，走现有来源诚实、冲突冻结与首轮冻结头。
- **Knowledge（客观/文档型/默认对模型只读/可版本化与按密级移植）**：独立为 `KnowledgeCollection` 一等概念，支持三种来源作用域：`shared`（编队共享 `shared/knowledge/`）、`seat`（席位专属 `advisors/<id>/knowledge/`）、`mount`（带元数据的本机外部只读目录）。

#### 3.2 三层 DSH-First 知识库承载体（由轻到重，按需启用）

| 层级 | 适用场景 | 承载体与检索方式 | 是否自造引擎 |
|---|---|---|---|
| **Tier A：工作流口径 / 规范 / 模板（小体量）** | 财务科目表、法务审合同清单、固定汇报模板 | **直接放进该席专属 `skills/<name>/references/`**，效仿 `vendor/dsh/packages/skill/skill-office` | **0 自造**（100% DSH 原生 `skill` + `read` + `ui-skill`） |
| **Tier B：本地 Markdown/TXT 知识库 + 企业外部知识库** | 席位/团队的制度文档、业务档案库、Notion/Confluence/飞书/已有 RAG 服务 | • 本地目录：在 `seat.yaml` 声明 `classification`（`public / internal / confidential`）与 `trust`（`curated / external-untrusted`），L0 紧凑目录进冻结头（≤1,000 chars，保 B8 Prompt Cache），检索阅读直接走 **DSH 原生 `grep`/`glob`/`read` + Web `@file` + 右栏 `ui-sidebar-documentpreview`**；<br>• 外部企业库：直接配 **DSH 原生 `dsh-mcp-client` + `dsh-mcp-resources`**（`base` 已预装！） | **0 检索引擎自造**（仅补极薄的目录声明 + Lite-IFC 密级污点映射） |
| **Tier C：本地大量 PDF / DOCX / XLSX / PPTX 混合知识库（按需启用）** | 本地存放几十上百份 Word/Excel/PDF 财报、合同、研报，DSH 原生 `ripgrep` 无法检索二进制正文 | 复用本仓**现有** `cabinet-core/verify/document-reader.ts`（零依赖提取文本与行号/页码）+ `tokenizeLexical`（中文 2-gram）+ **Node 内置 `node:sqlite` FTS5/BM25** 派生缓存（落 `dshCachePath('cabinet', 'kb-index.db')`，与 DSH `session-search.db` 完全同构），通过极薄工具 `kb_search` 返回行号/页码片段，再用现有 `read_document` 精读溯源 | **零第三方 npm 依赖、零外部进程**，可删可秒级重建，非 PDF/Office 场景甚至无需打开 SQLite |

#### 3.3 Lite-IFC 精细污点闭环（直接修掉现有 `authorizedDirs` 缺陷）
- `cabinet-external` 席位在校验期与 `checkHardGuardSync` 同步硬守卫中，**硬拒挂载或读取 `classification: 'confidential'` 知识集合**；
- `cabinet-general` 读取 `public` / `internal` 知识集合时**不再误触发 `confidentialRead` 污点**（仅读 `confidential` 集合或 `shared/confidential/` 时置位），彻底消除现存误弹窗；
- 读取 `trust: 'external-untrusted'` 集合（如本地下载的第三方研报目录）时同步置位 `untrustedInput` 污点并加 `<untrusted_external_data>` 隔离包装；
- 历史 `advisors/<id>/topics/*.md` 收编为席位可写笔记集合（`seat-notes`），接入上述检索路径，顺手修掉 `brain-hooks.ts` 永不传 `queryHint` 的旧缺陷。

---

### 轴 4：让 Repo 明白如何定制——显性入口、安全升级与严守薄 UI 预算

1. **Repo 显性定制地图**：
   - 在 `packages/dsh-smart-assistant/packs/` 显性放置内置蓝图（`executive-cabinet/`），并配一份从根 `AGENTS.md` 与 `docs/README.md` 直链的 **`docs/guides/customization.md`**，一页讲清目录契约、30 秒增改幕僚、能力边界、知识库与 MCP 接入。
   - 包级全局选项（如 `activePack`、`dataDir`、`deskDir`）走 `cabinet-host` 的 **Cordis `Config` Schema**（兼容 DSH `dsh-settings` / `cordis.patch.yml`），绝不另建全局 JSON。
2. **`.pack-lock.json` 3-Way Provenance 保护用户主权**：
   - 首次种出蓝图时记录各文件初始 `sha256` 到 `<cabinetHome>/.pack-lock.json`；
   - 用户删除的示范席位重启**永不复生**（修掉 `seed.ts:105-119` 缺陷）；
   - 包升级时对比 `lockSha / diskSha / newPackSha`：未改过的文件允许用户 opt-in 无损升级，用户改过的文件永不覆盖并给出可读 diff 提示。
3. **CLI 确定性校验与透视（零客户端行数成本）**：
   - `pnpm cabinet:validate [pack|home]`：静态校验 Schema、拓扑孤岛/悬空引用、安全天花板、技能 `requires-tools` 跨档兼容性、知识库密级合法性与 Gate 16；
   - `pnpm cabinet:inspect [pack|home]`（同步扩展 `/cabinet-diag`）：一张表打出**组织拓扑 + 每席有效工具（含 `restrict` 裁剪项）+ 隔离技能列表 + 知识集合与密级 + 模型档位 + 绑定例程**；
   - `pnpm cabinet:export-seat` / `import-seat`：遵循 `cloneSeatSafe` 安全剥离红线（强制剔除 `MEMORY.md`、`currentSessionId`、`confidential` 正文与本机绝对路径），实现单席/整包安全共享。
4. **严守 Gate 7b（2,691 / 3,000 行）的薄 UI 策略 + 编辑即时生效**：
   - 浏览器端**直接享受 DSH 原生能力**：`/skill` 与右栏技能预览走 `ui-skill`，`@file` 与右栏文档预览走 `ui-reference` + `ui-sidebar-documentpreview`，只读 Preset YAML 走 `ui-agent-preset`；
   - `cabinet-panel.ts` 仅做**后端投影驱动的精简抽屉升级**（合并 `SOUL.md`、`canConsult` 复选、技能多选、知识集合与推理档位），净增严控在 Gate 7b 预算内；
   - **修复编辑不生效暗坑**：保存 `seat.yaml` / `SOUL.md` / 知识挂载时，空白会话直接 `clearSessionSnapshot(sid)`，活跃会话走 B8 增量通知并提示下一轮生效。

---

## 五、分期演进路线（垂直切片、步步可验）

| 阶段 | 核心交付（垂直切片） | 复用 DSH 原生点 | 预估风险 |
|---|---|---|---|
| **Phase 1：组织与蓝图显性化** | • `packs/executive-cabinet/`（`pack.yaml` + `advisors/<id>/seat.yaml` + 内聚 `routines`）+ v1 `cabinet.yaml` 兼容加载<br>• 结构化 `RosterDirectory` 注入冻结头 + 新席自动接入 `canConsult`<br>• `.pack-lock.json` 防删席复生 + 编辑 `SOUL.md`/席位即时生效<br>• `cabinet:validate` / `cabinet:inspect` + `docs/guides/customization.md` | `ctx.systemPrompt.section`、Cordis `Config` Schema | 低（几乎不动 `src/client/`） |
| **Phase 2：个体能力与技能真隔离（DSH 原生接入）** | • `SeatCapabilities` 校验解析器 + 解耦 `cabinet_calc`/`session_recall` 硬编码<br>• 接入 **`agent.ctx.tools.restrict`** 做只读/工具向下裁剪<br>• 接入 **`agent.ctx.skills.registerProvider`** 按席隔离技能 + `SKILL.md` 工具前置依赖校验<br>• 泛化 `modelProfile`（`'agent/request'` + `startActivation.agentOptions`） | `dsh-tools`、`dsh-skill`、`ui-skill`、`dsh-agent`、`dsh-subagent` | 中（须按测试宪法五级台阶补齐真实组合测试，验证 preset 级 `skill-filesystem` 调整不回归 Headless & Gate 8） |
| **Phase 3：一等知识库（三层渐进 + IFC 精细污点）** | • **3a（纯原生层）**：`KnowledgeCollection` 契约 + `shared/knowledge/` & `advisors/<id>/knowledge/` + L0 冻结头目录 + 精细 Lite-IFC 污点（修 `authorizedDirs` 误污染）+ `skills/<name>/references/` 范式 + 外接 `dsh-mcp-client`/`mcp-resources` 指南<br>• **3b（按需二进制办公检索层）**：复用 `document-reader.ts` + `tokenizeLexical` + Node 内置 `node:sqlite` FTS5 缓存与 `kb_search` + 收编 `topics/` | `tool-fs-search`、`ui-reference`、`ui-sidebar-documentpreview`、`dsh-mcp-resources`、`node:sqlite` | 中（3a 极轻低风险；3b 独立验收中文召回与 IFC 污点对抗单测） |
| **Phase 4：可移植打包与薄 UI 收尾** | • `export-seat` / `import-seat`（安全剥离）+ 3-way 蓝图升级提示<br>• 精简重构 `cabinet-panel.ts` 统一席位抽屉 + Routine UI 增删改（严守 Gate 7b < 3,000 行） | `dsh-client-ui-primitives`、`ui-skill`、`ui-reference` | 中（重点守 Gate 7b 行数余量） |

---

## 六、待你 Review 与拍板的 4 个关键问题

1. **蓝图包位置**：是否将 `packages/dsh-smart-assistant/seeds/default-showcase/` 直接演进为 `packages/dsh-smart-assistant/packs/executive-cabinet/`（随包自闭分发 + `docs/guides/customization.md` 顶层导航），还是希望在仓库根新建 `packs/`（构建期打包拷入）？
2. **知识库节奏（Phase 3a vs 3b）**：是否认同先落 **3a（DSH 原生 `references/` + 本地目录密级/L0 目录 + 原生 `grep/read` + 原生 MCP 资源）**，再按真实办公文档（PDF/DOCX/XLSX）需求决定是否紧跟 **3b（`node:sqlite` FTS5 `kb_search`）**？还是希望 3a + 3b 在 Phase 3 一次到位？
3. **默认蓝图是否自带示范知识库**：是否在 `packs/executive-cabinet/` 里给 1–2 个席位（如 `finance`、`chief`）预置 2–3 份精简可读的示范参考文档，让新用户与维护者打开仓库一眼看见知识库长什么样？
4. **组织拓扑边界**：近期保持 **`hub-and-spoke`（单主理人前台 + 专席单跳 + 显性分组）** 是否足够，还是已经存在「多主理人 / 幕僚多跳链式协作」的强需求？
