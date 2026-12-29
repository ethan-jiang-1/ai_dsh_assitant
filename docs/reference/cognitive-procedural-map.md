# 智能体内容层 × 确定性流程层因果地图

> 本页面向接手定制、排障或扩展的维护 Agent，一页讲清：**哪些部分靠声明式数据与提示词驱动（Cognitive），哪些部分靠确定性代码与 DSH 原生机制强制执行（Procedural），两者在哪些接缝点对接，以及「改什么 → 动哪里 → 怎么验」**。
> 完整定制步骤见 [`docs/guides/customization.md`](../guides/customization.md)，L0–L4 五阶扩展与伴生插件实操见 [`docs/guides/companion-extension-cookbook.md`](../guides/companion-extension-cookbook.md)，源码派生全量表面查表见 [`docs/reference/customization-atlas.generated.md`](customization-atlas.generated.md)，三档物理隔离与上下文预算权威契约见 [`docs/contracts/presets.md`](../contracts/presets.md) 与 [`docs/contracts/security.md`](../contracts/security.md)，架构决策理由见 [显性蓝图与原生裁剪 Note](../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md)。
> 模型行为应达成的 What 见 [`contracts/agent-behavior.md`](../contracts/agent-behavior.md)；本页只讲数据面与组装面。

## 一、双平面分工：谁决定「想什么」，谁决定「能做什么」

```text
声明数据（pack.yaml / seat.yaml / SOUL.md / MEMORY.md / skills / knowledge）
   │
   ├──▶ [Cognitive 内容组装面] ──▶ 组装进系统提示词 / 工具定义 / <available_skills> / 增量消息
   │         （决定模型看到的身份、委派路由线索、方法论与记忆）
   │
   └──▶ [Procedural 流程与安全面] ──▶ DSH 原生钩子 / 纯核同步守卫 / 协调器 / 审批状态机
             （决定哪些工具实际可达、路径读写是否硬拒、污点如何传播、专事/派单状态如何落盘）
```

**核心铁律**：安全边界、物理三档隔离、密级过滤、算术与引文核验、记忆 200 行上限与专事状态机**全部由 Procedural 层确定性兜底**，绝不依赖 `SOUL.md` 或系统提示词里的「口头嘱咐」。

## 二、模型可见 8 个组装面一览

| # | 模型可见面 | 数据真源 | 组装/运行时归属 | 说明 |
|---|---|---|---|---|
| 1 | 档位底座 Persona 与隔离规则 | `personas/general.md`（生成 general/headless 两份 `persona` 标量）+ `patches/cabinet-core.patch.yml` 的另两档 tier prompt | [`packages/dsh-smart-assistant/personas/general.md`](../../packages/dsh-smart-assistant/personas/general.md) → [`cabinet-core.patch.yml`](../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) / [`headless.patch.yml`](../../packages/dsh-smart-assistant/headless.patch.yml)（UI 降噪拆至 [`executive-shell.patch.yml`](../../packages/dsh-smart-assistant/patches/executive-shell.patch.yml)） | 按会话 bound preset 注入系统提示词最前部；由 Gate 8 守护共享 honesty 段一致性、已生成块与源一致 |
| 2 | 冻结热记忆头（`cabinet:brain`） | `seat.yaml`、`SOUL.md`、`USER.md`、`shared/MEMORY.md`、`advisors/<id>/MEMORY.md`、`shared/commitments.md`、`shared/conflicts.json`、`advisors/<id>/topics/`、知识目录 | [`packages/dsh-smart-assistant/src/core/brain/snapshot.ts`](../../packages/dsh-smart-assistant/src/core/brain/snapshot.ts) + [`packages/dsh-smart-assistant/src/host/brain-hooks.ts`](../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) | 每根会话首轮冻结一次（14,000 字符上限）保 Prompt Cache；`ephemeral` 会话走独立临时提醒；通用子代理（非 `cabinet_ask`）跳过 |
| 3 | 作用域化技能目录（`<available_skills>`） | `presets/assistant/skills/`、`<cabinetHome>/skills/`、`advisors/<id>/skills/` | [`packages/dsh-smart-assistant/src/host/skill-provider.ts`](../../packages/dsh-smart-assistant/src/host/skill-provider.ts) + `scanSkillDirectoryEntries` | 经 DSH 原生 `agent.ctx.skills.registerProvider` 按 `capabilities.skills.mode`、`tiers`、`seats`、`requires-tools` 过滤并在热刷新时通知 |
| 4 | 宿主工具与向下裁剪后的原生工具 Schema | 预设原生工具 + 宿主工具 + `seat.capabilities.tools` | [`packages/dsh-smart-assistant/src/host/verify-tool.ts`](../../packages/dsh-smart-assistant/src/host/verify-tool.ts) | `verify_deliverable`/`read_document`/`kb_search`/`cabinet_calc`/`session_recall` 等按能力注册；`disableNativeTools` 与 `fsMode: read-only` 经 DSH 原生 `agent.ctx.tools.restrict()` 裁剪全局与预设祖先层工具，原生工具提示段随可见性自动隐藏 |
| 5 | 增量记忆同步与单轮思考偏好（`agent/pre-step`） | 活记忆增量队列 + 本轮 `SessionTurnIntent` | [`packages/dsh-smart-assistant/src/host/brain-hooks.ts:155-226`](../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L155-L226) | 不改写首轮冻结前缀，以 `MEMORY_NOTICE_SOURCE_KIND` 附着增量变化或本轮委派/深度提示 |
| 6 | 跨席请托与派单回调（`cabinet_ask`） | `canDispatch` / `canConsult` + 目标席 `preset`/`clearance` | [`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) | 主理人客厅（`isPrimarySeatId && role === 'bound-seat'`）物理隐藏 `cabinet_ask`；保留于 `primary-topic`、`matter` 与非主理人 `canDispatch: true` 席位；单跳子代理 `spawn(agentPreset)` 或根会话 FIFO，完成/拒批后合并投递回调消息并自动传导污点 |
| 7 | 独立专事创建与续接（`cabinet_open_matter`） | `primary` 席 + `<cabinetHome>/shared/matters.json` | [`packages/dsh-smart-assistant/src/host/roster-bridge.ts:755-815`](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L755-L815) + [`packages/dsh-smart-assistant/src/host/matter-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) | 仅主入口客厅/分话题可用；专事内不可再开专事；支持候选比对 `needs_choice`、续接与归档 30 天内自动重开 |
| 8 | 能力成长与知识入库（`propose_skill` / `ingest_knowledge`） | 非 `ephemeral` 根会话 | [`packages/dsh-smart-assistant/src/host/growth-coordinator.ts:870-955`](../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L870-L955) | 技能只生成待审提案卡（不直接写磁盘）；入库做文本可读性校验、防注入与版本 `.archive/` 替代 |

## 三、声明字段真实消费口径表（诚实清单）

| 声明位置与字段 | 是否进系统提示词 | 确定性流程（Procedural）消费 | 说明与常见误区 |
|---|---|---|---|
| `seat.displayName` / `seat.id` | **是**（冻结头 `Seat`） | 会话标题锁定、`cabinet_ask` 标识、专事转交头 | 改 `displayName` 对新会话或重置后立即进模型上下文 |
| `seat.roleSummary` | **是**（冻结头 `Duty` + 主席无 `whenToConsult` 时的委派摘要） | Hover 卡片与面板副标题 | **属模型可见行为面**：存量修改须附行为验证 |
| `seat.preset` / `seat.clearance` | **是**（Tier Persona + 冻结头标识） | 决定可挂载预设、网络/Shell 物理隔离、知识库密级过滤与 `checkHardGuardSync` | `cabinet-external` 硬禁 `confidential` 与 `cabinet_calc` |
| `seat.canDispatch` / `seat.canConsult` | **是**（冻结头 `Delegatable Peer Roster`） | 挂载 `cabinet_ask` 并校验目标席是否在白名单 | 仅 `cabinet-general` 可开 `canDispatch` |
| `seat.routing.whenToConsult` | **是**（截断至 **28 字**编入主席 `Delegatable Peer Roster`） | `cabinet:inspect` 与路由校验 | 超出 28 字会被截断，核心触发词须放前 28 字内 |
| `seat.routing.cannotHandle` / `typicalOutputs` | **否** | **仅 Schema 校验、`cabinet:inspect` 与 `cabinet:preview-prompt` 元数据** | **不会注入模型提示词**；需要模型严格遵守的禁区须写进该席 `SOUL.md` 或用 `capabilities` 硬关 |
| `seat.capabilities.tools` | 间接受影响（隐藏对应 `tool:*` 提示段） | `tools.restrict()` + `checkHardGuardSync` + 按需挂载 `cabinet_calc` / `session_recall` | `disableNativeTools` 经 DSH 原生继承层裁剪覆盖全局与预设工具 |
| `seat.capabilities.skills.mode` | 间接受影响（改变 `<available_skills>`） | `agent.ctx.skills.registerProvider`（`scoped` / `all`） | 过滤同时核对 `SKILL.md` 的 `metadata.tiers` 与 `requires-tools` |
| `seat.capabilities.modelProfile.reasoningEffort` / `maxTokens` | **否**（走请求参数） | `agent.model.select()`（推理档位）与 `agent/request`（`maxTokens`） | 同时透传给 `cabinet_ask` 子代理 `agentOptions` |
| `seat.capabilities.modelProfile.modelHint` | **否** | **仅 Schema 校验与 `cabinet:inspect` / `preview-prompt` 元数据** | 当前不改写 `agent/request` 模型路由；换模型走 DSH 原生选择 |
| `seat.suggestedRhythm` | **否** | **仅安全克隆模板与元信息** | **不会创建真实定时日程**；真实定时须声明 `routines[]` |
| `seat.routines[]` | **否**（触发时将 `prompt` 作为用户消息投递） | `RoutineCoordinator` 映射到 `ctx.schedule` / `DeskInboxWatcher` | `enabled: false` 不激活定时；`desk-inbox` 监听工作台 `inbox/` |
| `seat.knowledge[]` / `pack.knowledge[]` / `index.yaml` | **是**（紧凑 L0 目录编入冻结头） | `kb_search` 检索、Lite-IFC 染色（`confidentialRead` / `untrustedInput`）与全域只读硬拒 | — |
| `seat.authorizedDirs[]` | **是**（路径与读写模式列于冻结头） | `checkHardGuardSync` + `WriteApprover` 5 条件审批 + 密级/可信度染色 | `mode: read-write` 的实际写入仍受 `WriteApprover` 与步数预算约束 |
| `pack.organization.groups` | **否** | **仅 `cabinet:inspect` / `preview-prompt` `[metadata-only / not injected]` 元数据** | 不影响模型路由与提示词 |
| `pack.organization.lobbyTriageGuidance` | **是**（替换主理人/分话题冻结头 `Lobby Multi-Matter Triage` 段） | `pack.ts` 校验上限 2000 字符；未设时逐字节回落 `DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE` | **属模型可见行为面**：默认留空保持 Rung 5 金样逐字节一致 |
| `seat.starters[]` | **否**（点击后作为输入框草稿或自动发送用户消息） | 前端 `sidebar-slots.tsx` 优先渲染声明卡片 | 未声明时 100% 回退内置通用/分档开场白卡片 |

## 四、改什么 → 动哪里 → 怎么验（速查）

| 想改的目标 | 改哪里 | 零成本预览 / 验证命令 |
|---|---|---|
| 新建自定义蓝图包或新增席位骨架 | `packs/<id>/` 或 `<dshHome>/packs/<id>/` | `pnpm cabinet:init-pack -- --id <id>` · `pnpm cabinet:init-seat -- --id <seat> --pack <dir>` |
| 增改席位分工、技能、例程、知识库或禁用某原生工具 | `packs/<id>/advisors/<seat>/seat.yaml`、`SOUL.md`、`pack.yaml` | `pnpm cabinet:validate` · `pnpm cabinet:preview-prompt <seatId>` |
| 看清某席位最终看到的完整 Persona + 冻结头 + 工具 + 技能 + 元数据口径 | 只读透视（不启动 LLM / 浏览器） | `pnpm cabinet:preview-prompt <seatId> [--role matter] [--json]` |
| 调整预设层公共人设、安全红线或三档物理工具边界 | [`packages/dsh-smart-assistant/personas/general.md`](../../packages/dsh-smart-assistant/personas/general.md)（general/headless 共享 persona，再由 `pnpm gen-personas` 落两份 patch）· [`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml`](../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml)（三档差异、安全红线与工具边界；纯 UI 降噪改 [`executive-shell.patch.yml`](../../packages/dsh-smart-assistant/patches/executive-shell.patch.yml)）+ 契约文档 | `pnpm gen-personas && pnpm docs:atlas && pnpm build && pnpm typecheck && pnpm test:spec tests/host/cabinet-composition.spec.ts` |
| 修改宿主确定性拦截、污点传播、派单或专事状态机 | [`packages/dsh-smart-assistant/src/core/`](../../packages/dsh-smart-assistant/src/core/index.ts) 与 [`packages/dsh-smart-assistant/src/host/`](../../packages/dsh-smart-assistant/AGENTS.md) | 立卡后按 [`docs/testing.md`](../testing.md) 跑对应 Rung 2–5 测试 + `pnpm check` |
