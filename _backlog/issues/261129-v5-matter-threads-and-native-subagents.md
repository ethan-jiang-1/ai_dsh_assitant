---
status: 待落地
opened: 2026-11-29
---

# 收口卡：V5 多事项上下文隔离（客厅接单 → 一事一专事 + DSH 原生隔离专席子代理）与配套 UI/UX

> 立卡：2026-11-29 ｜ 状态：待落地 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：user — 2026-11-29 实机连续交办 3 件事暴露串台问题，经生态与 `vendor/dsh` 深度调研后明确要求技术与 UI/UX 同步设计并 promote 为 Goal-Driven Issue ｜ 可关闭：否

**问题与期望结果：** V4 实机试用中，用户在主理人对话里连续嘱咐 3 件完全无关的事（家庭 Party + 收购公司 + 技术培训）后，暴露出当前「单席单长会话 + 异步结果全回流客厅」的 4 重结构性缺陷：① 3 份无关交付长文交错倾倒进同一条客厅对话流，人眼翻乱且后续追问上下文彻底串台；② 后台专席绑死单一永生根会话，导致同专席（如 `research`）两件无关任务硬生生串行排队 90 秒、312 事件上下文混杂；③ Lite-IFC 污点按 `sessionId` 记账，外联 Party 的 `web-tainted` 直接传染同会话机密级收购事务；④ 左栏容易被后台机器会话塞乱。本卡在**零改动 `vendor/dsh`、保留原生 `ui-sidebar` 与三档物理隔离、吃透 DSH 原生 `dsh-subagent(spawn+agentPreset)` / `ui-subagent` / `tool.call.toolview` / `ui-workspace` / `dsh-session-reference`** 的前提下，交付一套**技术上下文彻底干净、UI/UX 丝滑直觉的两层原生协同驾驶舱**：客厅接单分诊只出卡片不刷屏、每件重事各自独立原生根会话（一事一窗、独立污点域、办完一键归档）、后台专席走 DSH 原生 `spawn(agentPreset)` 隔离子代理（同专席跨事项真并行零堵车、左栏原生隐藏、页头随时右栏分栏透视）。
**当前情况：** 研究专题 [261129-multi-matter-thread-isolation](../research/261129-multi-matter-thread-isolation/README.md) 已完成真机日志取证、`awesome-dsh-plugin/_digested/` 生态对照与 `vendor/dsh` 原生子系统源码实查并翻为 `已定性`；确认 `dsh-subagent`、`dsh-subagent-spawn-in-process`（`agentPreset: true`, `inheritsParentContext: false`, `depthLimit: true`, `agentOptions: true`）、`ui-subagent`、`ui-tool`（`tool.call.toolview`）与 `ui-reference` 全部已在 `dsh-base`/`dsh-web-app` 全局启用。本卡已完成 `V5-S1 → V5-S4` 四个垂直切片拆解与 12 条硬验收标准，随时可由 `/goal` 自主推进。
**未决问题：** 无阻塞项；`V5-S1` 强制先跑 `spawn(agentPreset)` + `agent/created` 绑定 `seatId` + Lite-IFC 实证探针，验证通过再进入 `V5-S2/S3`。
**下一步：** 等待用户确认或发 `/goal` 切出分支 `v5/matter-threads-and-subagents`，按 `V5-S1 → V5-S4` 依次交付并在 Light + Dark 双主题下复跑「同时交办 3 件无关事项」真机 LLM + CDP 终验与收口。

---

## 外部结果三要素

- **触发条件**：用户在客厅主理人对话里自然地一次或连续嘱咐多件无关事务（如同时交办“家庭 Party 方案 + 收购公司框架 + 技术团队培训”），或发起单件需要后台专席协作/多轮推进的重事项；随后逐一进入独立专事会话深聊追问、在右栏分栏透视隔离专席推演，办完后结案沉淀记忆并归档。
- **用户得到什么**：
  1. **清爽永不沦陷的客厅前台（`首 私人主理人`，左栏唯一置顶）**：日常闲聊（L0）、偏好记忆与简单提醒留在客厅；一旦一次交办 ≥2 件事或触发重事项，主理人通过 `cabinet_open_matter` 为每件事立项，**客厅对话流原地呈现可点击的 Grok-Bot 事项跳转卡（原生 `tool.call.toolview`）**，实时更新状态与 1 行核心结论，绝不再被 3 篇 300 字长文交错轰炸；
  2. **一事一窗、上下文 100% 干净的独立专事会话（Matter Session）**：每件事拥有独立的 DSH 原生根会话（标题即人话事项名，如 `收购决策框架`、`技术团队培训`、`家庭 Party 方案`），只接收该事项提炼后的干净简报（Clean Handoff，绝不把另两件事的脏上下文 `fork` 进来），在左栏自然带原生运行转圈、待审批橙点、未读完成蓝点与 `Mod+K` 检索；后续 20 轮追问、定时提醒、`/goal` 目标与 `进展与成果` 交付物全收束在本事项内；
  3. **同专席跨事项真并行 + 左栏零杂乱 + 右栏分栏透视**：后台专席委派（`cabinet_ask`）升级为调用 DSH 原生 `ctx.subagents.startActivation({ provider: 'spawn', childId, request: { agentPreset: targetSeat.preset, maxDepth: 1, ... }, delivery: 'caller' })`——Party 与培训同时派给 `调研与情报官` **真并行零排队**；同一专事内再次追问同一专席则经 `ctx.subagents.sendMessage` 无缝续聊；左栏原生隐藏后台子代理保持绝对整洁，专事页头经原生 `ui-subagent` 徽标支持**一键在右侧栏分栏打开财务官/调研官的隔离工作台**；归档专事时 DSH 原生自动联停名下运行中的子代理；
  4. **单事项级 Lite-IFC 安全围栏零传染**：三档物理隔离（`cabinet-sealed` / `cabinet-external` / `cabinet-general`）与同步路径读围栏完整作用于每个 `spawn` 专席子代理，且外部 `web-tainted` 污点严格锁死在对应专事会话内（Party 的外网污点永不传染机密级收购专事）；
  5. **连贯直觉的配套 UI/UX**：左栏 `首 / 事 / 话 / 财研秘` 三态视觉层次分明；客厅对话流事项卡 + 上方 `input.dock` 轻脉冲完成提醒 + 专事顶栏 `← 回客厅` + 专事行菜单 `✓ 结案沉淀并归档` + 事项级过滤的 `进展与成果` + 对齐后的 Day-0 起手卡，Light & Dark 双主题同等打磨。
- **完成条件**：`V5-S1 → V5-S4` 四个垂直切片全部落地，满足文末 `## 验收标准` 全部 12 条硬指标，在真实 DeepSeek LLM + 无头 Chrome CDP（**Light + Dark 双主题**）下完整重演「**同时嘱咐 3 件无关事项**」端到端走查并逐屏审图确认（`consoleProblems=0`、`exceptions=0`），`pnpm check`、`pnpm export-dist` 与 `pnpm release-smoke` 全绿。

---

## Goal-Driven 执行协议（`/goal` 自主推进纪律）

1. **分支与锚点纪律**：
   - 从 `master` 切出专用工作分支 `v5/matter-threads-and-subagents`；
   - **每个垂直切片（`V5-S1..V5-S4`）同步交付「代码 + 单测/集成测 + 契约更新」**，实跑本片必过证据后落 1 个独立 Commit 锚点并回填 `## 切片台账`；
   - 临时脚本与截图仅落 `runtime/tmp/`（Gate 10），禁止 `git add -A`，每次提交前核对 `git status` 与 `git diff --stat`。
2. **七条不可破红线**：
   - **绝不碰 `vendor/dsh/`**（只读铁律，Gate 5 机械阻断）；
   - **绝不禁用原生 `ui-sidebar`**（Gate 3），且**绝不使用 DOM/CSS hack 强藏侧栏会话行**（后台专席隐藏走 DSH 原生 `subagent` 机制）；
   - **零重复造轮子**：后台专席隔离执行走原生 `ctx.subagents`（`spawn` + `agentPreset`）与 `ui-subagent`；客厅对话流事项卡走原生 `tool.call.toolview`；专事列表/状态点/归档联停走原生 `ui-workspace` + `sessionController`；跨专事参考复用原生 `@` 会话引用（`dsh-session-reference`）；
   - **运行时核心零示范席位 ID 硬编码**（Gate 1：`chief`/`secretary`/`research`/`finance` 仅住 `seeds/default-showcase/`）；
   - **三档物理隔离与 Lite-IFC 只强不弱**（Gate 4：模型可见的 `tool-subagent` YAML 仍禁写 `agentPreset`/`allowedAgentPresets` 防低档逃逸；只有 Host 受控 `cabinet_ask` 经 `canConsult` + `evaluateCrossSeatTransfer` 后才以 `delivery: 'caller'` 调 `ctx.subagents.startActivation`，且外部返回强制包裹 `<untrusted_external_data>` 并只污染该父专事会话）；
   - **严守 4 条 DSH 跨版本护栏**（Gate 2：禁 `agents.roots()`、`agents.resume()`、`settings.register()`、手写 `session.v*.jsonl`；自定义 `MessageSourceMap` 必交叉 `& ContextFormed`）；
   - **薄客户端模块化与预算透明**：若新增 `matter-cards.ts` 与事项交互使客户端行数接近 `2,200`，先做共享原语抽取去重；若确需微调 Gate 7b 预算须同步更新 `checks/gates/build-freshness.mjs`、`tests/composition/v2-bundle.spec.ts` 与 `docs/policy.md`（硬上限绝不超 `2,500` 行，绝不靠丑陋单行压缩凑数）。
3. **禁止“测绿即过”的硬证据要求**：
   - **V5-S1（先探针后建楼）**：必须通过集成测试实证 `ctx.subagents.startActivation({ provider: 'spawn', childId, request: { agentPreset: 'cabinet-sealed', maxDepth: 1 }, delivery: 'caller' })` 触发 `agent/created` 时正确绑定 `seatId`、注入专席 `SOUL.md`/`MEMORY.md`/`cabinet_calc`、同步路径读围栏拦越权，且 2 个 `cabinet-external` 子代理并发启动零串行排队；
   - **V5-S2**：必须通过 Host/Routes 集成测试实证 `cabinet_open_matter` 创建干净专事根会话（零客厅脏历史）、`cabinet_ask` 跨事项并行 + 同事项 `(matterId, seatId)` 经 `sendMessage` 续聊、跨事项 Lite-IFC 污点完全隔离（Party `web-tainted` 不染收购专事）、以及 `POST /api/cabinet.matter` 结案归档；
   - **V5-S3**：必须通过客户端槽位测试实证 `tool.call.toolview`（`cabinet_open_matter` & `cabinet_ask`）卡片渲染与点击跳转、`进展与成果` 按事项隔离过滤、客厅全局活跃事项板、左栏 `首/事/话` 图标与悬浮卡、行菜单 `✓ 结案沉淀并归档`；
   - **V5-S4**：必须在真实 DeepSeek LLM + 无头 Chrome CDP（**Light + Dark 双主题**）下完整重演「**客厅一次嘱咐 3 件无关事项（家庭 Party + 收购公司 + 技术培训）**」→ 客厅原地出 3 张跳转卡且无长文刷屏 → 左栏出现 3 条独立专事且后台专席不占左栏 → 两路外联调研真并行 → 点进专事验证干净上下文 + 事项级 Handoff Rail + `ui-subagent` 右栏分栏透视 + 结案归档；同时实敲 `/routine` 与 `/goal` 并核验 `consoleProblems=0`、`exceptions=0`、`pnpm check`、`pnpm export-dist`、`pnpm release-smoke` 全绿。
4. **遇阻停点（触发即转 `等人拍板`，绝不强行绕过）**：
   - `ctx.subagents.startActivation` 在真实 DSH Web 运行时与 `agent/created` 存在无法通过预绑定 `childId` 解决的竞态或 preset 挂载失败；
   - 子代理 `approval/asked` 在真实 DSH Web 端无法被用户经原生 `ui-subagent` 看见或批准；
   - 客户端总行数即使合理模块化去重后仍逼近 `2,500` 行硬上限。

---

## 切片台账（跨对话 / `/goal` 唯一进度源）

| 切片 | 主题 | 状态 | 核心交付与必过证据 | 提交锚点 |
|---|---|---|---|---|
| **V5-S1** | `cabinet-core` 事项域模型 + 原生 `spawn(agentPreset)` 子代理绑定探针 | 未开始 | `cabinet-core/src/roster/matters.ts` 新增 `MatterRecord` 与 `<cabinetHome>/shared/matters.json` 原子存取，`dispatches.ts` 扩展 `matterId`/`executionMode`/`childSessionId`；`packages/dsh-smart-assistant/package.json` 声明 `@deepseek-ai/dsh-subagent` peer/devDep；`cabinet-host` 新增 `bindSubagentSeat(childId, seatId, matterId)` 与 `resolveSeatForSession`（兼容冷恢复），让 `spawn(agentPreset)` 子代理 100% 继承专席 `SOUL.md`/`MEMORY.md`/同步路径读围栏/`cabinet_calc` 且污点严格隔绝。**必过证据**：Core/Host 集成单测实证 `cabinet-sealed` 子代理挂 `cabinet_calc` + 拦越权、两路 `cabinet-external` 子代理真并行、`pnpm check` 全绿 | — |
| **V5-S2** | 客厅分诊工具 `cabinet_open_matter` + 专事级 `cabinet_ask(spawn)` + 客厅静音回流 | 未开始 | `CabinetHostService.classifySessionRole` 扩展 `matter` 与 `subagent-seat`；在 `primary`/`primary-topic` 注册 `cabinet_open_matter`（仅带单事项 Clean Handoff 简报新建原生根会话、支持 `initialSeat` 立即开工、防专事内套娃）；升级 `cabinet_ask` 经原生 `ctx.subagents.startActivation({ provider: 'spawn', delivery: 'caller' })` 跨事项真并行、同事项 `(matterId, seatId)` 经 `sendMessage` 续聊、外部回执强制 `<untrusted_external_data>` 且只染父专事会话；客厅不倒灌长文，只更新 `matters.json` 状态与 1 行摘要；新增 `GET /api/cabinet.state` `matters[]` 与 `POST /api/cabinet.matter`（创建/结案归档）；更新 `decision-routing` 技能与 `cabinet-general` 分流规范。**必过证据**：Host/Routes 集成单测（含跨事项污点隔离 + 结案归档）+ `pnpm check` 全绿 | — |
| **V5-S3** | 配套 UI/UX：`tool.call.toolview` 事项跳转卡 + 左栏视觉层次 + 事项级视图与闭环 | 未开始 | 新增 `src/client/matter-cards.ts` 注册原生 `tool.call.toolview`（`key: 'cabinet_open_matter'` 渲染可点击 Grok-Bot 事项卡，实时同步状态与 1 行结论，1 键 `openSession` 跳入专事；`key: 'cabinet_ask'` 渲染紧凑协同交接卡替代原始 JSON 行）；升级 `sidebar-slots.ts` 明确 `首/事/话/专席` 视觉语法、专事悬浮详情与行菜单 `✓ 结案沉淀并归档`，对齐 Day-0 3 张起手卡；升级 `session-views.ts` 让专事内 `进展与成果` 严格按 `matterId` 过滤、客厅内呈现「活跃事项总览板」；`ambient-dock.ts` 客厅轻脉冲提示专事完成/待确认并一键跳转；Light + Dark 双态 CSS 精调。**必过证据**：Client 槽位全量单测 + `pnpm check` 全绿 | — |
| **V5-S4** | 真实 LLM「3 件事并发」Light/Dark 双态 CDP 终验 + 文档/笔记/归档与发版收口 | 未开始 | 真实 DeepSeek LLM + 无头 Chrome CDP 在 Light/Dark 双主题完整重演「客厅一次嘱咐 3 件无关事项」全动线（3 张卡片、3 条独立左栏专事、两路调研真并行、`ui-subagent` 页头右栏分栏透视、无跨事污点传染、结案沉淀归档、`/routine` & `/goal` 实敲、`consoleProblems=0`、`exceptions=0`）；更新 `docs/` 架构与决策账本（`V5-D1..V5-D4`），沉淀 `notes/implemented/2026-11-29-v5-matter-threads-and-native-subagents.md`，归档本卡与研究题 `261129-multi-matter-thread-isolation`，跑通 `pnpm check && pnpm export-dist && pnpm release-smoke`，fast-forward 合入 `master` 并重启单实例 dev | — |

---

## 技术与 UI/UX 协同设计摘要

详见已定性研究专题：[261129-multi-matter-thread-architecture.md](../research/261129-multi-matter-thread-isolation/261129-multi-matter-thread-architecture.md)。

1. **两层原生拓扑**：
   - **用户可见层（左栏 `高管幕僚台` 原生根会话）**：唯一置顶 `首 私人主理人（客厅）` + N 条独立专事根会话（`事 <事项名>`，`cabinet-general` 档位）；
   - **后台专席执行层（DSH 原生 `spawn` 子代理）**：由 Host 受控 `cabinet_ask` 按 `(matterId, seatId)` 派生，原生隐藏出左栏、跨事项真并行零排队、同事项内支持 `sendMessage` 续聊、页头 `ui-subagent` 原生支持右侧栏分栏透视与 Stop、归档自动联停。
2. **客厅静音与精准分流**：
   - L0 轻聊 / 单句提醒 / 记偏好留在客厅；≥2 件无关事务或需派后台专席/出交付包的重事项必调 `cabinet_open_matter`（Clean Handoff，绝不 `fork` 客厅脏历史）；
   - 专事完成后详细交付与 `present` 留在专事会话内，客厅仅刷新事项卡片状态 + 1 行结论与 `input.dock` 轻脉冲（左栏对应专事亮原生未读蓝点）。
3. **1v1 专席直连平滑保留**：`我的幕僚` 画廊中的 `1v1 直连` 继续按需懒启独立专席会话，满足用户主动单独找财务官/调研官聊专项的需求，与后台 `spawn` 子代理互补不冲突。

---

## 验收标准

| 编号 | 验收项 | 核验方式（硬证据） |
|---:|---|---|
| **AC-01** | `cabinet-core` 新增 `MatterRecord` 与 `<cabinetHome>/shared/matters.json` 原子存取（零 DSH 导入、零示范席位硬编码），`DispatchRecord` 扩展 `matterId`/`executionMode`/`childSessionId` | Core 单测 + Gate 1 校验 |
| **AC-02** | Host 侧 `bindSubagentSeat` + `ctx.subagents.startActivation({ provider: 'spawn', childId, request: { agentPreset: targetSeat.preset, maxDepth: 1 }, delivery: 'caller' })` 实证生效：断网 `cabinet-sealed` 子代理具备 `cabinet_calc` 与同步路径读围栏且无外网工具；两路 `cabinet-external` 子代理并发启动零串行排队 | Host 集成测试 + 真机并行时间戳日志实证 |
| **AC-03** | 客厅注册 `cabinet_open_matter`（仅挂载在 `primary`/`primary-topic`，专事会话内禁挂防无限套娃），创建全新干净的 DSH 原生根会话（Clean Handoff，仅传该事项简报，不夹带客厅其他无关事项上下文） | Host 单测 + 真机专事会话日志 `user/message` 实查 |
| **AC-04** | 同事项内再次向同一专席请托时复用 `(matterId, seatId)` 可继续子代理（`ctx.subagents.sendMessage`），跨事项则严格隔离新建独立子代理；且外联 `cabinet-external` 返回经 `delivery: 'caller'` 由 Host 强制包裹 `<untrusted_external_data>` 并**仅污染该父专事会话**，绝不传染其他专事或客厅 | Host/Lite-IFC 集成单测 |
| **AC-05** | 客厅静音回流生效：专事完成时详细回复与 `present` 仅落在专事会话内部，客厅不追加多篇长文，而是实时更新 `matters.json` 摘要/状态并在 `conversation.input.dock` 浮出轻提醒（带 1 键跳转） | Host/Routes/Client 单测 + 真机 CDP 截屏对比 |
| **AC-06** | 原生 `tool.call.toolview` 注册 `cabinet_open_matter` 事项跳转卡与 `cabinet_ask` 紧凑交接卡：在客厅对话流原地展示标题、实时状态灯、隔离签、1 行结论与 **`进入独立对话 →`** 按钮，点击直达对应专事会话 | Client 槽位单测 + Light/Dark CDP 实点击跳转验证 |
| **AC-07** | 左栏视觉层次与生命周期清晰：唯一置顶 `首 私人主理人`，普通区展示 `事 <事项名>`（带原生状态点与悬浮进展卡），后台 `spawn` 专席子代理原生隐藏不占左栏（零 DOM/CSS hack）；行菜单提供 **`✓ 结案沉淀并归档`** 并真实调用 `POST /api/cabinet.matter` 归档专事 | Client/Routes 单测 + CDP 实测 |
| **AC-08** | 专事内部体验闭环：顶栏常驻 `← 回客厅` 且原生 `ui-subagent` 页头徽标可在右侧栏分栏打开隔离专席工作台；`进展与成果` 严格按当前 `matterId` 过滤（不串显示其他事项交付物）；客厅的 `进展与成果` 升级为「全局活跃事项总览板」 | Client 单测 + CDP 截图确认 |
| **AC-09** | `decision-routing` 技能与 `cabinet-general` 提示词明确三档分流律，且 Day-0 3 张起手卡对齐为高价值动作（深想拆解 / 交办多件事分窗 / 常规流程）；用户仍可通过 `我的幕僚 → 1v1 直连` 单独与专席对话 | Prompt/Client 单测 + Day-0 CDP 实测 |
| **AC-10** | 真实 DeepSeek LLM + 无头 Chrome CDP（**Light + Dark 双主题**）完整重演「客厅一次嘱咐 3 件无关事项（家庭 Party + 收购公司 + 技术培训）」端到端实测：产出 3 张卡片 + 3 条独立专事 + 两路调研真并行 + 零长文刷屏 + `consoleProblems=0`、`exceptions=0` | 逐屏 CDP 截图审图 + 会话日志取证 |
| **AC-11** | 实机验证 `/routine` 与 `/goal` 斜杠命令及 `dev-task` headless 组合零回归；三档物理隔离（Gate 4：`cabinet-external`/`cabinet-sealed` 无提权工具且 YAML `tool-subagent` 无 `agentPreset`）全绿 | Gate 4/8 校验 + CDP 实敲 + `dev-task` 验证 |
| **AC-12** | 全部仓库红线与发版地板全绿：`vendor/dsh` 洁净（Gate 5）、`ui-sidebar` 保留（Gate 3）、薄客户端预算守卫（Gate 7b `<= 2,500` 行）、现行 `docs/` 更新、沉淀决定笔记 `` `notes/implemented/2026-11-29-v5-matter-threads-and-native-subagents.md` ``、本卡与研究专题双归档 | `pnpm check` + `pnpm export-dist` + `pnpm release-smoke` 全绿 |

---

## 仍未取

- （V5 落地后由用户实机在客厅连续交办多件事，终验拆窗节奏、卡片观感与右栏透视专席的真实手感）

## 关闭条件

- `V5-S1` 至 `V5-S4` 全部交付并在 `## 切片台账` 记录真证据与提交锚点；
- `AC-01` 至 `AC-12` 全部核验通过（含「3 件事并发」Light + Dark 双态真实 LLM + CDP 逐屏审图）；
- 沉淀决定笔记 `notes/implemented/2026-11-29-v5-matter-threads-and-native-subagents.md` 并完成 `审查：` 记录；
- 本卡 `git mv` 归档至 `_backlog/_archive/settled_issues/`，同步将研究题 `261129-multi-matter-thread-isolation` 整目录归档至 `_backlog/_archive/research/`，全仓 `pnpm check`、`pnpm export-dist`、`pnpm release-smoke` 全绿并合入 `master`。
