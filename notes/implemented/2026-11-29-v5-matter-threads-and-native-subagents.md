# V5 多事项上下文隔离（客厅接单 → 一事一专事 + DSH 原生隔离专席子代理）与配套 UI/UX

日期：2026-11-29 · 状态：**implemented**（V5 `V5-S1..V5-S4` 在分支 `v5/matter-threads-and-subagents` 全量落地并通过真实 DeepSeek LLM「同时交办 3 件无关事项」Light/Dark 双主题无头 Chrome CDP 逐屏审图验收；架构与决策同步见 [docs/architecture.md](../../docs/architecture.md)、[docs/contracts/product.md](../../docs/contracts/product.md)、[docs/decisions.md](../../docs/decisions.md) 与 [docs/policy.md](../../docs/policy.md)）

## 问题与动机

V4 实机试用中，用户在主理人对话里一次连续嘱咐 3 件完全无关的事（家庭 Party + 收购公司 + 技术培训）后，暴露出旧“单席单长会话 + 异步结果全回流客厅”架构的四重根因缺陷：
1. **用户视角与模型上下文双重串台**：3 份无关事务的数百字交付交错回流进同一条客厅长对话，既难以查阅又污染后续追问的 LLM 上下文窗口；
2. **同专席跨事项硬串行堵车**：后台专席绑死单一永生根会话，导致 Party 与技术培训同时委派给 `research` 时被迫 FIFO 排队 ~90 秒，且 300+ 事件跨主题混杂；
3. **Lite-IFC 污点跨事项传染**：外联 Party 产生的 `web-tainted` 标记在单一主会话内直接传染机密级收购决策上下文；
4. **左栏噪音与缺乏事项级生命周期**：后台机器专席会话与人类工作线程混排，缺少“立项 → 专事独立推进 → 结案沉淀归档”的一等抽象。

## 已落地决定（V5-D1..V5-D4）

1. **V5-D1 · `cabinet-core` 事项域模型 + 预绑定 `spawn(agentPreset)` 子代理席位解析（`V5-S1`）**：
   - 新增 `packages/cabinet-core/src/roster/matters.ts`（`MatterRecord`、`specialistChildren`、`<cabinetHome>/shared/matters.json` 原子存取，零 DSH 依赖、零示范席位硬编码），`dispatches.ts` 扩展 `matterId` / `executionMode` / `childSessionId`；
   - `CabinetHostService` 新增 `bindSubagentSeat(childId, seatId, matterId)`、`commitMatter` 与冷重启恢复，`classifySessionRole` 与 `resolveEffectiveSeat` 优先识别预绑定专席子代理与 `matter` 专事根会话；
   - `brain-hooks.ts` 保留 B6（通用模型自派生子代理仍跳过顾问人格与长期记忆），同时允许 Host 受控预绑定专席子代理完整注入对应席位 `SOUL.md` / `MEMORY.md` / `USER.md`，并经 `verify-tool.ts` 与 `ifc-hooks.ts` 继承 `cabinet_calc`（断网档）与同步路径读围栏。
2. **V5-D2 · 客厅分诊工具 `cabinet_open_matter` + Clean Handoff + 客厅静音回流（`V5-S2`）**：
   - `roster-bridge.ts` 新增 `openMatter` / `closeAndArchiveMatter` 并在主理人/分话题（严禁挂在 `matter` 会话内防无限套娃）注册 `cabinet_open_matter`：为每件独立事务新建 `cabinet-general` 原生根会话（不置顶，保持客厅唯一置顶），只发送该事项提炼后的干净简报（Clean Handoff，绝不 `fork` 客厅脏历史）；
   - 专事内委派结果与 `present` 仅回流至对应专事会话，客厅绝不倒灌长文，仅同步更新 `matters.json` 状态与 1 行结论；
   - 新增 `GET /api/cabinet.state` `matters[]` 与 `POST /api/cabinet.matter`（`create` / `close-and-archive`），并更新 `cordis.patch.yml`、`decision-routing/SKILL.md` 与示范 `chief/SOUL.md` 确立三档分流纪律。
3. **V5-D3 · `cabinet_ask` 升级原生 `ctx.subagents`（`spawn(agentPreset)` 真并行 + `sendMessage` 同事续聊）（`V5-S2`）**：
   - 经 `canConsult` + Lite-IFC `evaluateCrossSeatTransfer` 后，通过预留 `childId` 先调用 `host.bindSubagentSeat` 再调 `ctx.subagents.startActivation({ provider: 'spawn', childId, request: { parent, prompt, agentPreset: targetSeat.preset, cwd, maxDepth: 1, agentOptions }, signal, delivery: 'caller' })`；
   - 跨事项同专席派生独立子代理实现真并行零排队；同事项再次向同一专席请托经 `ctx.subagents.sendMessage` 无缝续聊既有隔离上下文；
   - 外部 `cabinet-external` 返回经 `delivery: 'caller'` 由 Host 强制包裹 `<untrusted_external_data>` 并仅污染当前父专事会话，绝不传染其他专事或客厅；左栏原生隐藏后台子代理（零 DOM/CSS hack），专事页头经原生 `ui-subagent` 支持一键右栏分栏透视，归档专事时由原生 archive admission 自动联停运行中子代理。
4. **V5-D4 · 配套原生 UI/UX（`tool.call.toolview` 事项卡 + 左栏视觉语法 + 专事级隔离视图）（`V5-S3`）**：
   - 新增 `src/client/matter-cards.ts` 注册原生 `tool.call.toolview`：`cabinet_open_matter` 渲染实时 Grok-Bot 事项跳转卡（状态灯 + 专席隔离签 + 1 行结论 + **`进入独立对话 →`**），`cabinet_ask` 渲染紧凑专席交接卡替代原始 JSON 行；
   - `sidebar-slots.ts` 确立左栏 `首 / 事 / 话 / 专席` 视觉语法、专事悬浮卡、行菜单 **`✓ 结案沉淀并归档`**、专事页头 **`事 · 独立专事`** + **`← 回客厅`**，并将 Day-0 三张起手卡对齐为 `MODE · DEEP` / `MATTER · MULTI` / `ROUTINE · RUN`；
   - `session-views.ts` 让专事内 `进展与成果` 严格按 `matterId` 过滤，客厅内升级为「活跃专事总览板」；`ambient-dock.ts` 在客厅浮出专事交付/待确认 1 行轻脉冲；薄客户端实测 2,312 行，Gate 7b 预算同步定格为 `<= 2,500` 行。

## 为什么这样取舍（防复犯要点）

- **绝不靠 `fork` 客厅历史来创建专事**：`fork` 会把客厅里同时聊到的另外两件无关事务与旧污点一并复制进新专事，破坏上下文与安全边界；必须新建干净原生根会话并只传提炼后的单事项简报（Clean Handoff）。
- **绝不用 DOM/CSS hack 隐藏左栏后台会话**：DSH 原生 `dsh-subagent` + `ui-subagent` 已完整支持子代理原生隐身、页头目录透视、父行待审批橙点与归档联停，顺应平台机制零脆弱性。
- **绝不在 YAML `tool-subagent` 中开放 `agentPreset`/`allowedAgentPresets`**：模型可见的自派生工具仍锁在同档预设（Gate 4 机械守卫），只有 Host 受控 `cabinet_ask` 经 Lite-IFC 检查后才允许跨档派生，杜绝低档权限逃逸。
- **必须先 `bindSubagentSeat(childId, ...)` 再调 `startActivation({ childId, ... })`**：否则 `agent/created` 同步触发时 `verify-tool` 尚未识别 `cabinet-sealed` 席位，会导致 `cabinet_calc` 漏挂或读围栏回退为匿名席位。

## 验证证据

- **静态与测试地板**：`pnpm check` 全绿（17 套件 **105/105** 测试 + 17/17 V2 门禁，`src/client/**/*.ts` 2,312 / 2,500 行）；`pnpm dsh --profile dev-task --dump-config` 确认 headless 组合零回归；
- **真实 DeepSeek LLM + Light/Dark 双主题无头 Chrome CDP「同时交办 3 件无关事项」实测**（`runtime/tmp/v5-cdp-verify/`）：
  - 客厅首轮一次性调用 3 次 `cabinet_open_matter` 创建 `家庭 Party 方案`、`SaaS 收购决策框架`、`技术团队 AI 工程培训`，客厅仅留 5 行清爽回执 + 3 张原地可点击 `tool.call.toolview` 事项跳转卡 + `input.dock` 交付脉冲；
  - 多帧 `session.v4.jsonl.zstd` 落盘实证三事项首条简报呈严格对角隔离（零跨事项关键词泄漏）；
  - 后台 3 路专席子代理（两路 `research` `cabinet-external` `07:29:11.888Z` 与 `07:29:12.488Z` 相差 0.6s 并发启动、一路 `finance` `cabinet-sealed` `07:29:14.245Z`）真并行零排队、左栏零杂乱，专事页头原生 `1 个子智能体` 正常展开；
  - 专事 `进展与成果` 严格按 `matterId` 过滤，客厅活跃专事总览板一键 `结案归档` 真归档 `技术团队 AI 工程培训`，`/routine` 实发回执、`/goal` 菜单就绪；
  - Light（`#f8f9fb`）与 Obsidian Dark（`#09090b`）双主题逐屏审图清晰无错位，`consoleProblems=0`、`exceptions=0`。
- **发版地板**：`pnpm export-dist` 与 `pnpm release-smoke` 全绿。
