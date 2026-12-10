# Agent Note: 多事项上下文隔离——客厅接单、一事一专事与原生隔离专席子代理

Status: implemented

## Problem

V4 实机试用中，用户在主理人对话里一次连续嘱咐 3 件完全无关的事（家庭 Party、收购公司、技术培训），暴露出旧「单席单长会话 + 异步结果全回流客厅」架构的四重缺陷：

1. **用户视角与模型上下文双重串台**——3 份无关事务的数百字交付交错回流进同一条客厅长对话，既难查阅又污染后续追问的上下文窗口；
2. **同专席跨事项硬串行**——后台专席绑死单一永生根会话，Party 与技术培训同时委派给 `research` 时被迫 FIFO 排队，且数百事件跨主题混杂；
3. **Lite-IFC 污点跨事项传染**——外联 Party 产生的 `web-tainted` 标记在同一主会话内直接传染机密级收购决策；
4. **左栏噪音与缺事项级生命周期**——后台机器专席会话与人类工作线程混排，缺少「立项 → 专事独立推进 → 结案沉淀归档」的一等抽象。

## Decision

**事项域模型与预绑定子代理席位解析。** `packages/dsh-smart-assistant/src/core/roster/matters.ts` 定义 `MatterRecord`、`specialistChildren` 与 `<cabinetHome>/shared/matters.json` 的原子存取（零 DSH 依赖、零示范席位硬编码），`dispatches.ts` 扩展 `matterId` / `executionMode` / `childSessionId`。`CabinetHostService` 提供 `bindSubagentSeat(childId, seatId, matterId)`、`commitMatter` 与冷重启恢复；`classifySessionRole` 与 `resolveEffectiveSeat` 优先识别预绑定专席子代理与 `matter` 专事根会话。`brain-hooks.ts` 保留「通用模型自派生子代理跳过顾问人格与长期记忆」，同时允许宿主受控预绑定专席子代理完整注入对应席位的 `SOUL.md` / `MEMORY.md` / `USER.md`，并经 `verify-tool.ts` 与 `ifc-hooks.ts` 继承 `cabinet_calc`（断网档）与同步路径读围栏。

**客厅分诊、Clean Handoff 与静音回流。** `roster-bridge.ts` 提供 `openMatter` / `closeAndArchiveMatter`，并在主理人与分话题（严禁挂在 `matter` 会话内，防无限套娃）注册 `cabinet_open_matter`：为每件独立事务新建 `cabinet-general` 原生根会话（不置顶，客厅保持唯一置顶），只发送该事项提炼后的干净简报，绝不 `fork` 客厅历史。专事内的委派结果与 `present` 只回流对应专事，客厅不倒灌长文，仅同步 `matters.json` 状态与 1 行结论。`GET /api/cabinet.state` 暴露 `matters[]`，`POST /api/cabinet.matter` 提供 `create` / `close-and-archive` / `reopen` / `answer-pending` / `seen`。

**`cabinet_ask` 升级原生子代理。** 经 `canConsult` + Lite-IFC `evaluateCrossSeatTransfer` 后，用预留 `childId` 先 `bindSubagentSeat`，再 `ctx.subagents.startActivation({ provider: 'spawn', childId, request: { parent, prompt, agentPreset: targetSeat.preset, cwd, maxDepth: 1 }, signal, delivery: 'caller' })`。跨事项同专席各派生独立子代理，真并行零排队；同事项再次向同一专席请托经 `ctx.subagents.sendMessage` 续聊既有隔离上下文。外部 `cabinet-external` 的返回经 `delivery: 'caller'` 由宿主强制包裹 `<untrusted_external_data>`，只污染当前父专事。左栏原生隐藏后台子代理（零 DOM/CSS hack），专事页头经原生 `ui-subagent` 支持一键右栏分栏透视，归档专事时由原生 archive admission 联停运行中子代理。

**配套原生 UI/UX。** `matter-cards.ts` 同时注册原生 `conversation.chat.turnTail`（在客厅助手回复下方展开实时事项卡，含状态灯、专席隔离签、摘要、交付物、内联拍板块与 `展开卷宗 →`）与 `tool.call.toolview`（`cabinet_open_matter` 渲染紧凑状态行 + `展开 →`，`cabinet_ask` 渲染紧凑专席交接卡替代原始 JSON 行）。左栏默认由 `action-board.ts`（`sidebar.workspaces` priority -10）呈现「私人主理人」大锚点与「手头的事」分组行动看板，`sidebar-slots.ts` 提供行菜单 `✓ 结案沉淀并归档`、专事顶栏 `← 私人主理人` 与回退行徽章（左栏演进见 [面向普通用户的桌面私人助理 UX](2026-11-29-ordinary-user-ux-shell-redesign.md)）；`session-views.ts` 让专事内 `进展与成果` 严格按 `matterId` 过滤，客厅内升级为活跃专事总览板；`ambient-dock.ts` 仅浮出非事项单点提醒（收件箱、记忆确认与待裁决冲突）。客户端预算由门禁 7b 封顶，现行值以 [`docs/policy.md`](../../../docs/policy.md) 为唯一真源。

**改口连续性（先查、拿不准就问、没有才新开）。** `cabinet_open_matter` 在模型工具路径上先跑纯谓词 `wouldGateOpenMatter`：带 `matterId` 续接已存在事项（近 30 天归档先由原生 `reopenMatter` 恢复；改名经原生 `sessionController.rename` 并以被接受的标题回写 `MatterRecord.title`），带 `asNew: true` 才确认新建；两者都没有且存在可比对事项时，工具返回 `needs_choice` 与候选清单（`matterId` / 标题 / 状态 / 最近更新，排除同轮兄弟，未归档 + 近 30 天归档，按更新时间取前 15），由模型比对后带 `matterId` 续接、带 `asNew` 新建，拿不准时用原生 `ask_user_question` 问主人一次。标题全等仍优先于 `asNew`；`matterId` 与 `asNew` 同传直接报错；门控只挂在模型工具路径，`POST /api/cabinet.matter create` 与直接调 `openMatter` 的路径不受影响。客户端把 `needs_choice` 结果画成一行核对态，turnTail 不画事项卡。旧方案由交付物「已被取代」契约关档，长会话由原生 compaction 承接；不做存量迁移。

## Alternatives considered

**靠 `fork` 客厅历史来创建专事**——否决。`fork` 会把客厅里同时聊到的另外两件无关事务与旧污点一并复制进新专事，同时破坏上下文隔离与安全边界；必须新建干净根会话并只传单事项简报。

**用 DOM/CSS hack 隐藏左栏后台会话**——否决。原生 `dsh-subagent` + `ui-subagent` 已支持子代理原生隐身、页头透视、父行待审批橙点与归档联停；自绘隐藏只会随上游布局变化碎裂。

**在 YAML `tool-subagent` 里开放 `agentPreset` / `allowedAgentPresets`**——否决。模型可见的自派生工具必须锁在同档预设（门禁 4 机械守卫）；只有宿主受控的 `cabinet_ask` 经 Lite-IFC 检查后才允许跨档派生，否则低档席位可以自行逃逸到高档工具面。

**维持单长会话并对结果做摘要收敛**——否决。摘要解决不了污点传染与并行排队：外联污点会随摘要进入机密上下文，同专席跨事项仍然串行；两者都是结构问题，不是长度问题。

**给「事」加版本链（`threadId` + 侧栏折叠历史版本）**——否决。它要求数据模型加层、侧栏改造，且每次改口仍新开会话再用 UI 拼回去，容易滑向已否决的左栏树状结构；改口留在同一会话，侧栏天然一事一行。

**把事项清单注入系统提示**——否决。系统提示按会话冻结，清单会过期；每轮注入又常驻吃 token 并打碎 KV 缓存。候选清单只在该工具调用时出现，永远最新、零常驻成本。

**挂载 DSH 的 `tool-session-query` 让模型自己搜历史**——否决。上游 opt-in 会常驻多份工具 schema；跨会话授权只看 `cwd` 全等，而所有席位与事项都开在同一 `<deskDir>`，等于让普通会话无污点地读机密事项正文；全文索引默认关闭，且 FTS5 `unicode61` 对连续中文基本无效。

**宿主按关键词或实体相似度自动合并**——否决。「销售团队 Party」与「太太的聚会」共享 Party 却无关，错合并会污染上下文与污点边界，代价远大于多问一句。

**每次改口新开会话并携带上一版简报**——否决。用户仍看到多张卡，上一版里的宾客、预算、偏好等细节会在摘要里丢失；长会话本由原生 compaction 承接。

## Consequences

一件事一个原生根会话，用户视角清爽、模型上下文互不污染，同专席可以真并行；外部返回只在父专事内可见，客厅只留回执。代价是会话数量随事项增长，`matters.json` 与 `dispatches.json` 成为必须保持一致的两份持久状态；冷重启恢复与专事级视图过滤都依赖 `matterId` 的正确传播。

## Negative knowledge

**必须先 `bindSubagentSeat(childId, …)` 再 `startActivation({ childId, … })`。** 顺序反了，`agent/created` 同步触发时 `verify-tool` 还没识别 `cabinet-sealed` 席位，结果是 `cabinet_calc` 漏挂或读围栏回退成匿名席位——症状是「断网档居然没有计算器」。

**`cabinet_open_matter` 不得挂在 `matter` 会话内。** 那允许事项套事项无限递归，且每层的 Clean Handoff 都会再复制一次简报。

**门控不得进 `MatterCoordinator.openMatter` 本体。** 主人从左侧「新建事项」走的是同一方法；门控若在方法体内，主人的手动新建会被模型门控拦住。谓词在工具路径先跑，`openMatter` 只负责续接/新建语义。

**同轮兄弟必须从候选里排除。** 一次交办两件无关新事时，第一件刚建好就会出现在第二件的候选里，把「客厅一拆多」拦成一次多余往返；按「同一来源会话、本轮由本工具新建」排除，并在 `onTurnStart` / `onTurnEndCleanup` / `onSessionDisposed` 清理。直接 `openMatter` 建的预置事项不算兄弟。

**`needs_choice` 不得画成事项卡。** 客户端 turnTail 选择器与 toolview 都按结果头前缀跳过；漏一处就会出现一张「新事项 · 办理中」的幽灵卡，用户以为事情已经派出去。

**改名必须回写原生返回的 accepted title。** 原生 `rename` 会清洗控制字符、压成单行并按 UTF-8 截断；用模型原始入参写 `MatterRecord.title` 会与原生会话标题不一致。

**候选行不得带事项摘要。** `MatterRecord.summary` 可能来自交付物结论；把它塞进客厅的工具结果，等于让未染污的客厅读到可能机密的结论文本，模糊 Clean Handoff 与污点边界。标题是主人自己起的人类名，足够做匹配；拿不准正是要问人的场景。

## Testing

`tests/core/roster-and-rotation.spec.ts` 钉住事项域模型与轮转；`tests/host/cabinet-host-and-roster.spec.ts` 钉住预绑定、席位解析与冷重启恢复；`tests/host/cabinet-routes.spec.ts` 钉住事项路由；`tests/host/real-loop-replay-and-chaos.spec.ts` 用真实子代理激活钉住并行、续聊与污点包裹；`tests/host/scenario-transcript.spec.ts` 的提交场景（`open-matter-ask-sealed`）逐字节比对「客厅 → 事项 → 断网专席」的完整转录；`probes/cdp/webui-frozen-journeys.ts` 验证事项卡与专事级视图。`tests/host/matter-revision-continuity.spec.ts` 钉住门控、`matterId` 续接 / 改名 / 归档恢复 / 30 天窗口、`asNew`、同轮兄弟、手动新建不受门控与 Lite-IFC 预判；`tests/client/action-board-and-native-ux.spec.ts` 钉住 `needs_choice` 不出幽灵卡；`checks/eval/cases/cluster_lobby_matter_handoff.yaml` 的 `lobby-matter-revision-continuity` 与 `lobby-matter-ambiguity-asks` 钉住真模型行为（回放 + live）。
