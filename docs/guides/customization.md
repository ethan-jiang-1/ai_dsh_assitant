# 幕僚定制与蓝图包指南（Cabinet Customization）

> 本指南说明如何一眼看清本仓幕僚的**组织结构、个体能力边界、技能与例程**，以及如何安全定制新幕僚或整套行业编队，同时 100% 守住 DSH 原生契约与物理三档隔离红线。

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

- **首次引导与防复生**：首次启动按 `cabinet-host.activePack`（默认 `executive-cabinet`）编译并种出 `<cabinetHome>/`；同步写入 `<cabinetHome>/.pack-lock.json` 记录初始文件 `sha256`，**包升级永不覆盖用户修改，已删除的示范席位重启永不复生**。
- **向下兼容**：历史运行态实例（无 `advisors/<id>/seat.yaml`，字段全在 `cabinet.yaml`）无损继续运行；若存在 `advisors/<id>/seat.yaml`，宿主启动时以 `seat.yaml` 声明覆写静态字段，保留 `cabinet.yaml` 的运行态 `currentSessionId` / `revision` / `deskDir`。

## 二、两层能力模型：三档物理天花板 + 原生细粒度裁剪

每个席位通过 `preset`（物理天花板）与可选 `capabilities`（细粒度向下裁剪）声明能力，全部映射到 DSH 原生能力（零外置自造引擎）：

```yaml
capabilities:
  tools:
    fsMode: read-only             # 可选：read-only | read-write（read-only 经 system-prompt/assemble 隐藏 write/edit 并由 checkHardGuardSync 硬拒）
    calc: true                    # 可选：开启离线 cabinet_calc（cabinet-external 物理禁开）
    sessionRecall: false          # 可选：开关 session_recall（仅 cabinet-general 允许开启）
    disableNativeTools:           # 可选：向下禁用单个原生工具（全局/继承工具走 agent.ctx.tools.restrict，预设自有工具走 assemble + hard guard）
      - schedule_create
  skills:
    mode: scoped                  # 可选：scoped（仅可见 seat.skills + workspace-discovery + 席位私有 skills/） | all（同档位兼容策展技能）
  modelProfile:
    reasoningEffort: high         # 可选：off | low | medium | high | max | inherit（经 agent/request 与 subagent agentOptions 原生生效）
    maxTokens: 4096               # 可选：单轮输出上限
```

- **技能真隔离（DSH 原生 `skills.registerProvider`）**：宿主在 `agent/created` 时为每个席位挂载作用域化的 `SkillProvider`；`mode: scoped` 席位的 `<available_skills>` 与 Web `/skill` 列表仅暴露本席 `skills`、`workspace-discovery` 及 `<cabinetHome>/advisors/<id>/skills/` 私有技能，并按 `SKILL.md` frontmatter `metadata.tiers` / `metadata.requires-tools` 过滤，彻底杜绝跨档工具幻觉。

## 三、30 秒新增或调整一名幕僚

### 方式 A：在蓝图包或 `<cabinetHome>` 中声明式定制（推荐，可 Git 版本管理）

1. 在 `advisors/` 下新建或复制一个子目录 `advisors/<new-id>/`（如 `advisors/legal/`）；
2. 编辑 `advisors/legal/seat.yaml`：
   - 填写 `id`（须与目录名一致）、`displayName`、`roleSummary`、`badge`、`color`；
   - 选择物理安全天花板 `preset`（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）与 `clearance`（`external` 强制 `internal`）；
   - 写清 `routing.whenToConsult` / `routing.cannotHandle` / `routing.typicalOutputs`——宿主会将其自动编译进主理人冻结头的 `Delegatable Peer Roster`，主理人无需修改自身 `SOUL.md` 即可准确委派；
   - 按需挂载 `skills`（对应 `presets/assistant/skills/` 或 `<cabinetHome>/skills/` 中的 DSH 标准 `SKILL.md`）与专属 `routines`；
3. 编辑 `advisors/legal/SOUL.md` 描述该幕僚的沟通风格与工作纪律；
4. 若修改的是蓝图包，在 `pack.yaml` 的 `seats:` 与 `organization.groups:` 中登记 `legal`，并把 `legal` 加入主理人 `seat.yaml` 的 `canConsult`；若在运行态通过 Web UI/API 新增或克隆，`autoConnectNewSeatsToPrimary: true` 会自动接入主理人 `canConsult`。

### 方式 B：运行态面板与实时生效

- 在 Web UI「我的幕僚」面板创建/编辑/克隆席位，或在「档案与冲突」编辑 `advisors/<id>/SOUL.md`；
- 保存后，空白会话自动清理缓存快照即时生效，已有对话会话经 B8 安全增量通知在下一轮应用变更（无需重启）。

## 四、校验与透视命令

修改蓝图包或运行态 `<cabinetHome>` 后，直接用两条零成本 CLI 命令自检组织拓扑、路由与完整性：

```sh
pnpm cabinet:validate                                    # 校验默认蓝图包（packs/executive-cabinet）
pnpm cabinet:inspect                                     # 打印完整组织分组、席位档位、技能、例程与路由摘要
pnpm cabinet:validate /path/to/pack-or-cabinet-home      # 校验自定义蓝图包或运行态 <cabinetHome>
pnpm cabinet:inspect --json                              # 输出机器可读 JSON 报告
```

运行中也可直接在会话输入 `/cabinet-diagnostics inspect` 查看当前运行态幕僚编队总览。

## 五、不可逾越的安全与 DSH 原生边界

- **三档物理天花板不可突破**（详见 [`docs/contracts/presets.md`](../contracts/presets.md) 与 [`docs/contracts/security.md`](../contracts/security.md)）：`cabinet-external` 永不可持 `confidential` 密级或跨会话检索；`cabinet-sealed` 永无外网与 Shell；`tool-working-directory` 全局禁用。
- **控制面文件只读防篡改**：`cabinet.yaml`、`pack.yaml`、`.pack-lock.json` 与 `advisors/*/seat.yaml` / `SOUL.md` / `MEMORY.md` 均受纯同步 `checkHardGuardSync` 保护，禁止模型通过底层 `write`/`edit` 改写。
- **技能纯英文约定（随包内置）**：[`packages/dsh-smart-assistant/presets/assistant/skills/`](../../packages/dsh-smart-assistant/presets/assistant/skills/work-delivery/SKILL.md) 遵循 DSH 原生 `SKILL.md` 规范与 Gate 16 纯英文校验；用户个人自定义技能放 `<cabinetHome>/skills/`，不受此限。
