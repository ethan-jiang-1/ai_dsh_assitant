# 幕僚定制与蓝图包指南（Cabinet Customization）

> 本指南说明如何一眼看清本仓幕僚的**组织结构、个体能力边界、技能与例程**，以及如何安全定制新幕僚或整套行业编队，同时 100% 守住 DSH 原生契约与物理三档隔离红线。全景矩阵查表见 [`docs/reference/customization-atlas.generated.md`](../reference/customization-atlas.generated.md)，L0–L4 分阶扩展与伴生插件指北见 [`docs/guides/companion-extension-cookbook.md`](companion-extension-cookbook.md)，架构决策理由见 [显性单源图谱与壳核拆层 Note](../../notes/implemented/architecture/2026-12-13-customization-legibility-and-shell-split.md) 与 [Sentinel ToolPolicy 与伴生扩展位 Note](../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md)。

## 一、显性目录契约：一个目录看清一套编队，一个子目录看清一名幕僚

内置开箱示范编队位于 [`packages/dsh-smart-assistant/packs/executive-cabinet/`](../../packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml)（纯声明式数据，运行时核心代码零席位 ID 硬编码）：

```text
packages/dsh-smart-assistant/packs/executive-cabinet/
├── pack.yaml                   # 编队名片、组织拓扑（hub-and-spoke / primarySeatId / 分组 / 新席自动接入策略）与席位顺序
├── USER.md                     # 主人画像初始模板
├── desk/README.md              # 干净工作台初始说明
├── shared/
│   ├── MEMORY.md               # 跨席共识模板
│   ├── commitments.md          # 承诺账本模板
│   └── conflicts.json          # 冲突冻结队列初始态
└── advisors/
    └── <seat-id>/              # 单幕僚自包含目录
        ├── seat.yaml           # 身份、路由契约（whenToConsult / cannotHandle）、安全档位、技能、专属例程
        ├── SOUL.md             # 角色宪章与沟通气质（不再手写同伴花名册）
        └── MEMORY.md           # 初始席位记忆模板
```

- **首次引导、伴生包解析与防复生**：首次启动按 `cabinet-host.activePack`（默认 `executive-cabinet`）依次查找 `<dshHome>/packs/<id>`、随包 `packs/<id>/`，并支持包说明符 `<pkgName>` / `<pkgName>:<pack-id>`（通过 `SafeBoundaryFs` 直接解析已安装伴生 npm 包随附的 `packs/<pack-id>/`，找不到指定包时显式记录 warning 并回退默认包），编译并种出 `<cabinetHome>/`；同步写入 `<cabinetHome>/.pack-lock.json` 记录初始文件 `sha256`，**包升级永不覆盖用户修改，已删除的示范席位重启永不复生**。
- **推荐集成声明（`recommendedIntegrations`）**：`pack.yaml` 与 `seat.yaml` 支持声明建议接驳的外部 MCP 服务（`server` / `summary` / 可选 `credentialRefs` / `suggestedPolicies`）；严禁硬编码真实凭据（`sk-*`/`ghp_*` 等）或本机私密路径，`export-seat` 与 `cloneSeatSafe` 会强制校验并过滤剥离其中任何不安全凭据/本机路径（仅保留可移植符号 `credentialRefs`）。
- **本地 Sentinel 工具策略覆写（`<cabinetHome>/tool-policies.yaml`）**：用户可按 [`schema/tool-policies.schema.json`](../../packages/dsh-smart-assistant/schema/tool-policies.schema.json) 进一步收紧任意原生工具或 `mcp__*` / `mcp-resource:<server>` 的允许档位（`allowedTiers`）、污点（`taint`）与审批风险（`risk: read | local-draft | external-approval | deny`）；合并遵循只收紧不放宽单调规则，物理红线永不可放宽。
- **向下兼容**：历史运行态实例（无 `advisors/<id>/seat.yaml`，字段全在 `cabinet.yaml`）无损继续运行；若存在 `advisors/<id>/seat.yaml`，宿主启动时以 `seat.yaml` 声明覆写静态字段，保留 `cabinet.yaml` 的运行态 `currentSessionId` / `revision` / `deskDir`。

## 二、两层能力模型：三档物理天花板 + 原生细粒度裁剪

每个席位通过 `preset`（物理天花板）与可选 `capabilities`（细粒度向下裁剪）声明能力，全部映射到 DSH 原生能力（零外置自造引擎）：

```yaml
capabilities:
  tools:
    fsMode: read-only             # 可选：read-only | read-write（read-only 经 system-prompt/assemble 隐藏 write/edit 并由 checkHardGuardSync 硬拒）
    calc: true                    # 可选：开启离线 cabinet_calc（cabinet-external 物理禁开）
    sessionRecall: false          # 可选：开关 session_recall（仅 cabinet-general 允许开启）
    disableNativeTools:           # 可选：向下禁用继承层原生工具（全局 + Preset 祖先层，如 schedule_create / web_search / todo_write / glob / grep，由 agent.ctx.tools.restrict 原生裁剪并自动隐藏提示段，checkHardGuardSync 同步兜底）
      - schedule_create
  skills:
    mode: scoped                  # 可选：scoped（仅可见 seat.skills + workspace-discovery + 席位私有 skills/） | all（同档位兼容策展技能）
  modelProfile:
    reasoningEffort: high         # 可选：off | low | medium | high | max | inherit（经 agent/request 与 subagent agentOptions 原生生效）
    maxTokens: 4096               # 可选：单轮输出上限
```

- **技能真隔离（DSH 原生 `skills.registerProvider`）**：宿主在 `agent/created` 时为每个席位挂载作用域化的 `SkillProvider`；`mode: scoped` 席位的 `<available_skills>` 与 Web `/skill` 列表仅暴露本席 `skills`、`workspace-discovery` 及 `<cabinetHome>/advisors/<id>/skills/` 私有技能，并按 `SKILL.md` frontmatter `metadata.tiers` / `metadata.requires-tools` 过滤，彻底杜绝跨档工具幻觉。

## 三、一等知识库：共享库、席位专属库、只读挂载与远程 MCP 资源

与动态主观的长期记忆（`MEMORY.md`，`<= 200` 行）严格分离，客观只读参考资料通过**知识集合（Knowledge Collection）**显性挂载，分四层全走 DSH 原生能力：

1. **轻量口径 / SOP 随技能同行**：少量强绑方法论的参考表直接放在 `<skill>/references/`，随 DSH `skill` 工具按需读入。
2. **共享与席位专属本地知识库**：
   - 共享库放 `<cabinetHome>/shared/knowledge/`（如 `packs/executive-cabinet/shared/knowledge/index.yaml`）；
   - 席位专属库放 `<cabinetHome>/advisors/<id>/knowledge/`（如 `packs/executive-cabinet/advisors/finance/knowledge/index.yaml`）；
   - `index.yaml` 声明 `id`、`title`、`description`、`classification`（`public | internal | confidential`）与 `trust`（`curated | external-untrusted`）。
3. **本机只读目录挂载与统一检索（`kb_search`）**：
   - 在 `seat.yaml` `knowledge:` 声明 `scope: mount`（如公司制度文件夹或研报 PDF/DOCX/XLSX 目录），全席自动获得只读 `kb_search`（惰性 `node:sqlite` FTS5 + 中文 2-gram + `document-reader` 办公文档提取，缓存落 `<dshHome>/cache/cabinet/kb-index.db`，损坏自动重建；同时自动收编 `advisors/<id>/topics/`）；
   - **精细 Lite-IFC**：读 `public` / `internal` 知识库或标为 `internal` 的 `authorizedDirs` 不误触发机密审批；`cabinet-external` 硬拒 `confidential` 集合；`external-untrusted` 集合命中自动置位 `untrustedInput` 并加 `<untrusted_external_data>` 隔离框；所有只读知识库均禁止 `write`/`edit`。
4. **远程企业知识库（Notion / Confluence / 飞书 / 内部 Wiki）**：直接复用 DSH 原生 `dsh-mcp-client` + `dsh-mcp-resources`（已在 `vendor/dsh` `base` 闭包内置），在用户配置中声明 MCP server 即可，无需自造连接器。

## 四、30 秒新增或调整一名幕僚

### 方式 A：在蓝图包或 `<cabinetHome>` 中声明式定制（推荐，可 Git 版本管理）

1. 在 `advisors/` 下使用 `pnpm cabinet:init-seat -- --id legal --pack <packDir> --preset cabinet-sealed` 生成骨架（或新建子目录 `advisors/<new-id>/`；如需全新行业蓝图包可用 `pnpm cabinet:init-pack -- --id <packId>`）；
2. 编辑 `advisors/legal/seat.yaml`：
   - 填写 `id`（须与目录名一致）、`displayName`、`roleSummary`、`badge`、`color`；
   - 选择物理安全天花板 `preset`（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）与 `clearance`（`external` 强制 `internal`）；
   - 写清 `routing.whenToConsult`（前 28 字会编译进主理人冻结头的 `Delegatable Peer Roster`，主理人无需改自身 `SOUL.md` 即可委派）；`routing.cannotHandle` / `routing.typicalOutputs` 与 `organization.groups` / `modelProfile.modelHint` / `suggestedRhythm` 均标为 `[metadata-only / not injected]`，仅作 Schema 与 `cabinet:inspect` / `cabinet:preview-prompt` 元数据（**不**注入系统提示词；需模型遵守的行为边界请写进该席 `SOUL.md` 或 `capabilities`；如需调整客厅多事项分流话术，可在 `pack.yaml` 的 `organization.lobbyTriageGuidance` 可选覆盖，详见 [`docs/reference/cognitive-procedural-map.md`](../reference/cognitive-procedural-map.md)）；
   - 按需挂载 `skills`（对应 `presets/assistant/skills/` 或 `<cabinetHome>/skills/` 中的 DSH 标准 `SKILL.md`）、专属 `routines` 与可选开场白卡片 `starters`（未声明时自动保留内置通用/专席开场卡）；
3. 编辑 `advisors/legal/SOUL.md` 描述该幕僚的沟通风格与工作纪律；
4. 若修改的是蓝图包，在 `pack.yaml` 的 `seats:` 与 `organization.groups:` 中登记 `legal`，并把 `legal` 加入主理人 `seat.yaml` 的 `canConsult`；若在运行态通过 Web UI/API 新增或克隆，`autoConnectNewSeatsToPrimary: true` 会自动接入主理人 `canConsult`。

### 方式 B：运行态面板与实时生效

- 在 Web UI「我的幕僚」面板创建/编辑/克隆席位，或在「原始档案编辑」编辑 `advisors/<id>/SOUL.md`；
- 保存后，空白会话自动清理缓存快照即时生效，已有对话会话经 B8 安全增量通知在下一轮应用变更（无需重启）。

## 五、校验与透视命令

修改蓝图包或运行态 `<cabinetHome>` 后，直接用零成本 CLI 命令自检组织拓扑、模型可见提示词组装与完整性（字段真实消费口径与因果分工见 [`docs/reference/cognitive-procedural-map.md`](../reference/cognitive-procedural-map.md)）：

```sh
pnpm cabinet:validate                                    # 校验默认蓝图包（packs/executive-cabinet）
pnpm cabinet:inspect                                     # 打印完整组织分组、席位档位、能力、知识库、技能、例程与路由摘要
pnpm cabinet:preview-prompt chief                        # 零成本组装并预览该席位最终可见的 Persona + 冻结头 + 工具 + 技能 + 元数据口径
pnpm cabinet:init-pack -- --id legal-cabinet             # 生成完整自定义蓝图包骨架（pack.yaml + 初始主理人席位）
pnpm cabinet:init-seat -- --id legal --preset cabinet-sealed  # 在目标蓝图包中生成新席位骨架并登记到 pack.yaml
pnpm cabinet:validate /path/to/pack-or-cabinet-home      # 校验自定义蓝图包或运行态 <cabinetHome>
pnpm cabinet:inspect --json                              # 输出机器可读 JSON 报告
pnpm cabinet:export-seat <cabinetHome> <seatId> <outDir> # 安全导出可移植席位包（强制剥离 MEMORY.md、会话 ID、本机挂载与机密知识库）
pnpm cabinet:import-seat <cabinetHome> <pkgDir> [--id X] # 校验并导入席位包（自动接入主理人 canConsult）
pnpm cabinet:upgrade-preview <cabinetHome> [packDir]     # 3-way 蓝图升级预览（区分 fast-forward / keep-local / conflict / deleted-by-user）
```

运行中也可直接在会话输入 `/cabinet-diagnostics inspect` 查看当前运行态幕僚编队总览。

## 六、不可逾越的安全与 DSH 原生边界

- **三档物理天花板不可突破**（详见 [`docs/contracts/presets.md`](../contracts/presets.md) 与 [`docs/contracts/security.md`](../contracts/security.md)）：`cabinet-external` 永不可持 `confidential` 密级或跨会话检索；`cabinet-sealed` 永无外网与 Shell；DSH 0.3.0 已移除全局 `tool-working-directory`（若宿主仍提供则由 Gate 4 强制禁用）。
- **控制面文件只读防篡改**：`cabinet.yaml`、`pack.yaml`、`tool-policies.yaml`、`.pack-lock.json` 与 `advisors/*/seat.yaml` / `SOUL.md` / `MEMORY.md` 均受纯同步 `checkHardGuardSync` 保护，禁止模型通过底层 `write`/`edit` 改写。
- **技能纯英文约定（随包内置）**：[`packages/dsh-smart-assistant/presets/assistant/skills/`](../../packages/dsh-smart-assistant/presets/assistant/skills/work-delivery/SKILL.md) 遵循 DSH 原生 `SKILL.md` 规范与 Gate 16 纯英文校验；用户个人自定义技能放 `<cabinetHome>/skills/`，不受此限。
