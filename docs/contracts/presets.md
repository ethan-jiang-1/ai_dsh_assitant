# 三档能力预设与外挂边界契约（V2）

> 组合真源：[`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml`](../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) 与 [`packages/dsh-smart-assistant/patches/executive-shell.patch.yml`](../../packages/dsh-smart-assistant/patches/executive-shell.patch.yml)，由 Gate 4 与 Gate 8 机械强制。

## 一、三档物理隔离矩阵

| 能力面 | `cabinet-general`（综合协调） | `cabinet-external`（情报外联） | `cabinet-sealed`（内密核算） |
|---|---|---|---|
| `tool-fs` + `tool-fs-search` | 有（受 `checkHardGuardSync` 约束） | 有（严锁授权与非机密路径） | 有（仅授权目录与交付区） |
| `tool-web`（公网检索/抓取） | 无 | **有** | **物理无** |
| `tool-bash` / `tool-pwsh` | 无 | **物理无** | **默认物理无**（仅离线 `cabinet_calc`） |
| `tool-schedule` / `tool-ask-user` | **有**（定时与交互确认；V5.5 已收起 `command-goal` / `tool-goal` / `command-compact`） | 无（禁 goal/schedule） | 无（禁 goal/schedule） |
| `tool-todo` / `tool-present` | **有**（待办与呈现） | **有**（待办与呈现） | **有**（待办与呈现） |
| `session_recall`（基于内置 `ctx.sessionQuery`） | **有**（宿主注册，外源自动打污点） | **物理无** | **物理无** |
| `cabinet_ask` / `cabinet_open_matter` | `cabinet_ask` 按 `canDispatch` 挂载；`cabinet_open_matter` 仅主理人/分话题挂载 | 无 | 无 |
| `tool-subagent` | `spawn`（禁配 `agentPreset`） | `spawn`（禁配 `agentPreset`） | `spawn`（禁配 `agentPreset`） |
| `propose_skill` / `ingest_knowledge` | 全档非 `ephemeral` 根会话宿主注入（`cabinet-host` 能力成长提案与受控知识入库，受 Lite-IFC 与静态安全 Linter 约束） | 同左（禁入库 `confidential` 知识） | 同左 |

> DSH 0.3.0 已移除全局 `tool-working-directory` 模型工具；三档统一禁用红线随上游退场，Gate 4 仅在上游仍提供该行时继续强制禁用。

## 二、核心闭包与可选外挂红线

1. **核心零非闭包实验包**：bundle patch 仅允许引用 `vendor/dsh` `base` / `web-app` 发布闭包内自带插件，严禁写入 `@deepseek-ai/dsh-tool-session-query`、`browser-use`、`voice-input-bundle`、`directory-picker` 或把 `office-kit` / `skill-office` 冒充工具写进预设 `plugins:`（Gate 8 硬守）。
2. **可选浏览器扩展**：独立 overlay 成对挂载 `@deepseek-ai/dsh-browser-use` + `@deepseek-ai/dsh-experimental-browser-use-playwright-mcp` 于 `isolate: { browserUse: true }` 组内，硬锁 `mode: 'launch'`（`--isolated` 空白实例），严禁 `attach` 日用 Chrome。
3. **Host 拆行与 Headless 兼容**：Web 专有行 `cabinet-roster` 由 [`packages/dsh-smart-assistant/headless.patch.yml`](../../packages/dsh-smart-assistant/headless.patch.yml) 显式 `disabled: true`，保证 `dev-task` 无 pending 启动。该 overlay 还将 `agent-preset-registry` 的 `default` 设为 cabinet、替换 `system-prompt` 人设并禁用编码行；若 Headless 运行已有 `headlessStartup` 服务却缺少这些 overlay 证据（默认不是 cabinet 预设、人设未替换或编码行仍活跃），`cabinet-host` 的全局工具护栏会拒绝所有工具调用并指向 `./headless.patch.yml`，而不是让根平面工具的默认能力继续执行。缺少 `loader` 或 `system-prompt` 证据同样 fail-closed；编码行检测按包名 `name` 识别改名 row id，但 `@deepseek-ai/dsh-tool-subagent` 是共享包：显式 provider 的 spawn/acp 等实例（含自定义 `toolName`）允许，只有 `tool-subagent-fork`（或配置声明 `provider: fork` 的改名行）算编码行；共享包缺失或畸形 config 亦 fail-closed。所有非 `cabinet-*` 上游预设（含 DSH 0.3.0 web-app 的 `preset-chat`）在 Web 组合中 `disabled: true`；运行时显式非 cabinet 预设被归类 `ephemeral`，绝不回退成 `primary-topic`。通用 persona 的唯一可编辑源是 [`packages/dsh-smart-assistant/personas/general.md`](../../packages/dsh-smart-assistant/personas/general.md)，经 `pnpm gen-personas` 生成 core 与 headless；该 overlay 的 `- id:` 覆盖按 [product.md](product.md) 的整块替换语义执行，用户只能用于新建 profile，已有自定义 profile 需逐键保留。

## 三、常驻上下文预算与模型体验账本（Model Experience）

| 注入项 | 预算 / 机制 | 缓存与隔离策略 |
|---|---|---|
| 冻结热记忆头（`cabinet:brain`） | 总上限 **14,000 chars**（`SOUL` ≤ 3,500 · `USER.md` ≤ 2,500 · `shared/MEMORY.md` ≤ 3,000 · 席位 `MEMORY.md` ≤ 3,000 · 承诺 ≤ 1,500 · 词法摘要 Top 5） | `buildFrozenPromptSnapshot` 每根会话首轮冻结一次（不含逐轮变化时间戳），保持 LLM Prompt Cache 前缀稳定（B8）；`origin === 'subagent'` 跳过注入（B6） |
| 策展英文技能目录（`presets/assistant/skills/`） | 全英文精简目录由宿主在 `agent/created` 通过原生 `agent.ctx.skills.registerProvider` 按席位 `capabilities.skills.mode`（`scoped` / `all`）与 `SKILL.md` `metadata.tiers` / `metadata.seats` / `metadata.requires-tools` 过滤并热刷新注入模型（显式 `tiers`/`seats` 若为空或含未知 tier 则整条技能拒绝加载，不 fail-open 为全档位；技能目录或 `SKILL.md` 为软链一律拒读） `<available_skills>`（`ui-skill` 默认禁用，不向桌面用户暴露 `/skill` 命令）；共享扩展技能住 `<cabinetHome>/skills/`（rank 300），席位私有技能住 `<cabinetHome>/advisors/<id>/skills/`（rank 260） | Preset 级 `skill-filesystem` 仅扫 `<dshHome>/skills`（禁挂 `cabinet/skills`，Gate 4 硬守）；策展正文受 Gate 16 纯英文校验，fiber 卸载自动撤销 |
| 宿主注入与向下裁剪工具 schema | 全档挂载 `read_document` + `kb_search`（惰性 `node:sqlite` FTS5 缓存于 `dshCachePath('cabinet', 'kb-index.db')`，零第三方包，收编席位 `topics/`）+ `verify_deliverable` + `propose_skill` + `ingest_knowledge`（非 `ephemeral` 根会话）；`cabinet_calc`（`external` 物理禁开）与 `session_recall`（仅 `general` 可开）按 `capabilities.tools` 绑定；声明式 `primary` 席额外挂载 `remember_preference`、`revise_memory` 与 `cabinet_open_matter`；`capabilities.tools.fsMode: 'read-only'` 与 `disableNativeTools` 经 DSH 原生 `agent.ctx.tools.restrict()` 直接裁剪全局与 Preset 祖先层继承工具（覆盖 `write`/`edit`/`schedule_*`/`web_search`/`todo_write`/`glob`/`grep` 等，并自动隐藏对应 `tool:*` 提示段）+ `system-prompt/assemble` + `checkHardGuardSync` 向下收窄 | 物理天花板由 Host + Gate 4 双重保证，插件卸载时随 `ctx.effect` 清理 |
| 工作台隔离与推理档位（V3） | 三档 `agent-instructions` 均声明 `projectRootMarkers: ['.cabinet-desk', '.git']`，`skill-filesystem` 声明 `includeDefaultRoots: false`；`capabilities.modelProfile` 中 `reasoningEffort` 经原生 `agent.model.select()`（含 `onTurnIntentChange` 实时切换）与子代理 `agentOptions` 生效，`maxTokens` 经 `agent/request`（`prepend: true`）生效（`primary` 默认 `low`，尊重非思考模型 `off` 与显式 `model/selection`） | 杜绝 dev 仓根 `AGENTS.md` 与研发技能泄漏进运行态幕僚，确保前台收单 ~2–4s 响应 |
| B8 增量记忆同步（V3） | 活记忆更新时推进 `memoryRev`，经 `agent/pre-step` 在下一轮附加 `≤ 400 chars` 的 `系统通知`（`MEMORY_NOTICE_SOURCE_KIND`，历史旧值 `cabinet-memory-notice`，`& ContextFormed`） | 不改写首轮冻结的 `cabinet:brain` 系统提示前缀，100% 保持 LLM Prompt Cache 命中 |

## 四、关键决策与已否决路线（唯一正本在 `notes/`）

- **预设与上下文决策正本**：[三档物理隔离与 V2 切代](../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md) · [桌面记忆体验重构与 DREAM 可恢复跨会话整理](../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md) · [幕僚显性蓝图包、DSH 原生能力裁剪与一等知识库架构](../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) · [升级 DSH 0.2.2 架构边界与分发版本 0.3.0](../../notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md) · [无菌工作台 `.cabinet-desk` 与首轮冻结记忆头](../../notes/implemented/feature/2026-11-28-personal-agent-progressive-cabinet.md)
- **已否决禁区（重提前先读重启条件）**：[直接拼装社区高星第三方插件进入核心闭包](../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)
