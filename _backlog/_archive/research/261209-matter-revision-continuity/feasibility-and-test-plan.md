---
topic: 事项改口连续性（先查、拿不准就问、没有才新开）的 DSH 机制可行性复核与 S1–S4 测试设计
intent: 在动第一行源码前，用一手 `vendor/dsh` 源码与真实 `createRealCabinetHarness` 探针核实方案里每一条「现成能力」是否真的可用，钉住实施细节，并给出可执行、可判定的测试矩阵与已知评测基础设施缺口
---

# 可行性复核与测试设计：事项改口连续性

> 复核：2026-12-09 ｜ 基线 `c2caeaf`（master）｜ 方法：一手读钉住 `vendor/dsh` 与本仓源码 + 两个真实 `createRealCabinetHarness` 探针（临时 spec 跑过即删，未入库；证据见 §四）
> **结论：可行。** 不需要改 `vendor/dsh`，不需要给 `MatterRecord` 加字段，不改侧栏；方案中的「现成能力」逐项可用。有 6 个实施细节必须在 S1 钉住（§二），评测回放有一个必须补的测试基础设施缺口（§三-S4-A9）。

## 一、DSH 与本仓机制逐项核实

| # | 方案依赖 | 核实结论 | 一手证据 |
|---|---|---|---|
| 1 | 续接时改原生会话标题 | **可用**。`sessionController.rename` 先 `resolveAgent`（冷会话会 resume 成 live），再交给 `sessionTitle.rename`；后者要求 session 在 store 中 live，并做单行清洗与 UTF-8 截断，返回**已被接受的标题**。注：本仓 host/eval harness 把 `sessionController` 桩成内存 map，所以 host spec 验证的是「协调器怎么调 rename」，vendor 原生语义由源码与 `session-title` 测试覆盖。 | `vendor/dsh/packages/api/session-controller/src/commands.ts:202`；`vendor/dsh/packages/session/session-title/src/index.ts:411`；`tests/host/helpers/real-cabinet-harness.ts:593`；探针 ①（调用链） |
| 2 | 续接近 30 天归档事项 | **可用**。现有 `reopenMatter` 先 `workspaceRegistry.unarchiveSession`，再按 `archivedFromStatus` / 交付物 / 待决项重算状态；探针确认归档标记被清除且会话可继续收 followup。 | `matter-coordinator.ts:858`；探针 ① |
| 3 | `matterId` 续接 = 现有转交链 | **可用**。现有 `runOpenMatter` 的复用分支已做「`resolveAgent` → 继承来源污点/上下文 → `followup` → `reused: true`」；只需把「按标题全等找 existing」换成「按显式 `matterId` 找 existing」后复用同一段。 | `matter-coordinator.ts:709-751`；探针 ① |
| 4 | 候选清单数据 | **可用**。`CabinetHostService.getMatters()` 返回完整 `MatterRecord`（`matterId` / `title` / `status` / `summary` / `updatedAt` / `archivedFromStatus`），内存态天然最新，不需要读盘或新查询。 | `packages/cabinet-core/src/types.ts:271`；`matter-coordinator.ts:168` |
| 5 | 拿不准问主人一次 | **可用**。`cabinet-general` 预设已挂原生 `tool-ask-user`（`mode: timed`），lobby 工具 schema 金样已含 `ask_user_question`；选项芯片、`(recommended)` 预高亮、`user-question-reply` 回传均由 DSH 原生承接。 | `packages/dsh-smart-assistant/cordis.patch.yml:68`；`tests/fixtures/prompt-snapshots/cabinet-general.tool-schemas.expected.json:4`；探针 ② |
| 6 | 工具路径可被真实执行 | **可用**。`createRealCabinetHarness({ mountRoster: true, reconcileRoster: true })` 会把 `cabinet_open_matter` 绑定到主理人会话；`executeSingleTool` 可真实执行并拿到结构化结果。 | `roster-bridge.ts:738-814`；`tests/host/helpers/execute-tool.ts:18`；探针 ① |
| 7 | 「同轮兄弟」排除的轮次起点 | **可用**。`session/event` 的 `turn/start` 已调用 `MatterCoordinator.onTurnStart`；同一轮内连续两次工具调用共享同一个 turn。且 `cabinet_open_matter` 未声明 `isConcurrencySafe`，DSH 把它判为 `exclusive`（串行执行），不会出现两个 gate 同时放行的竞态。 | `roster-bridge.ts:265-268`；`matter-coordinator.ts:125`；`vendor/dsh/packages/core/tools/src/pipeline.ts:108` |
| 8 | 客户端两处渲染跳过 `needs_choice` | **可用，但必须改**。`turnTail` 选择器会收所有 `cabinet_open_matter` 结果，`resolveMatterBase` 在无 `matterId` 时会退化为「新事项」，当前会画幽灵卡；两处都按结果头前缀显式跳过即可。 | `matter-cards.tsx:122-137, 328-346, 360-375, 465-470` |
| 9 | 长会话由 DSH 承接 | **可用**。`cabinet-general` 预设已组装 `compaction-basic` + `tool-result-pruner`，无需为改口新开会话。 | `cordis.patch.yml:108-116` |
| 10 | 提示与 schema 金样 | **可用**。`DSH_SNAPSHOT=refresh` 可重生 `tests/fixtures/prompt-snapshots/*`；当前 `cabinet-general.tool-schemas.expected.json:107` 冻结了 `cabinet_open_matter` 的参数；场景转录（`open-matter-ask-sealed`）只含会话事件、不含工具 schema，创建路径 render 不变则不应漂移。 | `tests/host/prompt-and-schema-snapshot.spec.ts:25-34, 231`；`tests/host/scenario-transcript.spec.ts` |
| 11 | 评测能读事项数 | **可用，但缺 `lte`**。现有 grader 已从 `matters.json` 收 `meta.mattersCount` 并支持 `matters_count_gte`；补一个 `matters_count_lte` 即可。 | `checks/eval/lib/harness-adapter.ts:903`；`checks/eval/lib/grader.ts:284` |

### 已证伪 / 不成立的担心

- **「同一轮两个工具调用会并行，导致同轮兄弟都漏过门控」**：不成立。`cabinet_open_matter` 未声明 `isConcurrencySafe`，`pipeline.ts` 直接判 `exclusive`。
- **「归档会话 resume 会被 archived gate 拦」**：不成立。`reopenMatter` 先反归档再 `resolveAgent`，`underArchivedSession` 按 workspace 归档集合判，顺序是对的。
- **「改标题必须先写 `MatterRecord.title`，原生会话标题写不进去」**：不成立。`rename` 对 live 会话可用；冷会话由 `resolveAgent` 先 resume。注意要用返回的 accepted title 回写记录（见 §二-4）。

## 二、实施时必须钉住的 6 个细节

> 这 6 条不是否决项，是 S1 实现与测试要先定死的语义；前 5 条建议在代码里直接按「推荐」落地，第 6 条需要 Owner 拍一下产品口味。

1. **`asNew` 与「标题全等复用」的优先级。** 现状 `runOpenMatter` 先按标题全等找 existing，再谈其它参数。如果模型带 `asNew: true` 且标题恰好与现有一致，会被静默复用而不是新建。建议：**标题全等复用优先，`asNew` 只在无全等命中时生效**，并在 tool description / render 里写明；不要出现「模型说新建、宿主却复用」的无声矛盾。补一个 A5b 用例钉住。
2. **`matterId` + `asNew` 同传。** 语义冲突。建议直接返回 `ok: false` + 一段明确错误（不要静默择一），并保证不产生任何 write。
3. **直接传一个 > 30 天归档的 `matterId`。** 候选清单排除它，但 `getMatterById` 仍能查到；若不拦，模型可以复活一件主人已经忘记的旧事，违背 Owner「更早归档只能从左侧手动恢复」的裁决。建议：**`matterId` 路径同样执行 30 天窗口**，超窗返回错误并提示主人从左栏「已归档」恢复。补 A4b。
4. **改名用「被接受的标题」回写。** `sessionTitle.rename` 会清洗控制字符、压成单行、按 UTF-8 字节截断；`MatterRecord.title` 若仍用模型原始入参，会和原生会话标题不一致。建议：**先 `resolveAgent` → `rename` → 用返回值的 `title` 写 `MatterRecord.title` 与 tool result**；同时保留创建路径现有的 60 字符上限语义。补 A3b（超长/多空白/带控制字符标题）。
5. **Lite-IFC 审批发生在 gate 之前。** `ifc-hooks` 在 `tools/pre-execute` 里对带外部 `initialSeat` 的 `cabinet_open_matter` 发审批卡；gate 在 `execute` 里，晚一步。于是「有存量事项 + 外部 initialSeat + 首调被 gate」会先弹一张审批卡，随后返回 `needs_choice`（什么都没派），模型再带 `asNew`/`matterId` 调一次又可能弹第二张。建议：在协调器上暴露一个纯谓词 `wouldGateOpenMatter({ originSessionId, title, matterId, asNew })`，`ifc-hooks` 在跨席检查前调用它；**将被 gate 或带 `matterId`（续接不派单）的调用跳过跨席审批**。补 A1c（被 gate 的外部 initialSeat 调用不产生审批；`asNew` 重试只产生一次审批）。
6. **候选行里的「一句话摘要」会把事项正文带回客厅。** `MatterRecord.summary` 可能来自交付物结论（`summarizeDeliverableConclusion`），而多事项隔离的 Clean Handoff 约定是「客厅只留回执」。把摘要塞进 lobby 的 tool result，等于让未染污的客厅会话读到可能机密的结论文本，也让隔离边界变模糊。**建议候选行只给 `matterId` / 标题 / 状态 / 最近更新；不给摘要。** 标题是主人自己起的人类名，足够做匹配；似像非像正是要问人的场景。若 Owner 坚持要提示，至少对 `host.taint.effective(matter.sessionId).confidentialRead === true` 的事项省略摘要。这是本复核唯一建议再拍一次的产品/安全口味点。

补充（不单列条）：**同轮兄弟集合的生命周期**——按来源会话 keyed 的 `Set<matterId>`，在 `onTurnStart` / `onTurnInitiated` / `onTurnEndCleanup` / `onSessionDisposed` 清理；不要用全局集合（多会话并行会互相误伤）。实现成本约 10 行。

## 三、测试设计（S1–S4 + A12）

### S1 · 宿主门控与续接（A1–A7）

**落点**：新增 `tests/host/matter-revision-continuity.spec.ts`（同目录；复用 `createRealCabinetHarness` / `executeSingleTool` / `installReplay`；不要动 `ifc-taint-hardening.spec.ts` 的既有用例）。
**夹具形状**：

- `createRealCabinetHarness({ mountRoster: true, reconcileRoster: true })`，主理人 agent 用 `manifest.seats.find(s => s.primary).currentSessionId`；工具用 `executeSingleTool(ctx, { name: 'cabinet_open_matter', agent: chief, ... })`。
- 预置事项优先用 `roster.openMatter(...)` 直接建（绕过 gate，测试意图更清楚）；每次创建会向事项会话投递 handoff，`installReplay` 给足 text chunks，或在不需要事项会话跑完时用 spy 只断言 followup 入队。
- `sessionController` 在本仓 host harness 里是**桩**（`rename` 只写内存 map，`resolveAgent` 只查 live agent）：因此 A3 断言「协调器把 accepted title 调给 rename + `MatterRecord.title` 同步」，不要试图在 host spec 里验证 vendor 的字节截断；后者由探针 ① 与 vendor `session-title` 测试覆盖。

| 用例 | 布置 / 动作 | 断言（通过信号） | 反例 / 互补 |
|---|---|---|---|
| **A1** | 预置 1 件未归档事项；调工具，不带 `matterId`/`asNew`、标题不全等 | 结果 `needsChoice === true`；render 含该事项的 `matterId` 与标题；`getMatters().length` 不变；`ctx.agents.list()` 无新增；目标事项无新 followup | 空台账同调用 → 直接新建（A1 互补） |
| **A1b** | 空台账 | 工具 `ok: true`，新事项 + 新会话 | — |
| **A1c** | 预置事项；lobby 染污；调工具带外部 `initialSeat` | 若采纳 §二-5：`tools/pre-execute` **不**返回 `ask`（被 gate）；`execute` 返回 `needsChoice`。带 `asNew: true` 重试 → 恰好一次审批 | 不修则钉住「会先弹一次空审批」的现状，作为已知 UX 缺陷 |
| **A2** | A1 后带 `matterId` 再调 | `reused: true`；同一 `sessionId` 收到含新 brief 的 followup；事项数不变；来源污点继承（染污 lobby → matter taint 置位） | 未知 `matterId` → `ok: false`，错误里含候选标题，不新建 |
| **A3** | 带 `matterId` + 新 `title` | `sessionController.list()` 中该会话标题 = 新名；`MatterRecord.title` = 新名（用 accepted title） | 同 `title`（含仅空白差异）→ 不调 rename（用 rename 调用计数/标题 map 不变验证） |
| **A3b** | 超长 / 多空白 / 含控制字符 `title` | 记录标题 = 原生会话标题（一致）；不抛异常 | — |
| **A4** | 预置事项 → `closeAndArchiveMatter` → 带 `matterId` 调工具 | 先 reopen（`status !== 'archived'`、`workspaceRegistry.archivedSessionIds` 不含该 session）→ `reused: true`；事项数不变 | 归档 >30 天：不出现在 A1 候选；直接带该 `matterId` → 错误（§二-3） |
| **A5** | 有事项时带 `asNew: true` + 唯一新标题 | 新建事项与会话，行为同今日新建 | A5b：`asNew` + 与现有全等标题 → 按 §二-1 的裁决断言（建议复用，且 render 明示 `reused`） |
| **A6** | `onTurnStart('lobby')` → 工具建 A → 同 turn 工具建 B | 两次都 `ok` 且新建；B 不受 A 影响 | `onTurnStart('lobby')`（下一轮）→ 建 C：C 触发 `needsChoice` 且候选含 A、B |
| **A7** | 有事项时 `POST /api/cabinet.matter create` | 直接新建；不出现 `needsChoice` | — |
| **A8（客户端）** | 见 S2 | — | — |

**必跑**：`pnpm vitest run tests/host/matter-revision-continuity.spec.ts`（先红后绿）；改完再跑 `pnpm vitest run tests/host/ifc-taint-hardening.spec.ts tests/host/cabinet-routes.spec.ts tests/host/coordinator-failure-matrix.spec.ts` 防回归。

### S2 · 客户端选择器（A8）

**落点**：扩 `tests/client/action-board-and-native-ux.spec.ts`（已有 `createMatterTurnTail` / `createOpenMatterToolView` 的直接挂载夹具，happy-dom）。

| 用例 | 动作 | 断言 |
|---|---|---|
| A8a | 一个 turn 内给两个 `cabinet_open_matter` 结果节点：`[cabinet_open_matter needs_choice \| candidates=2]` + `[cabinet_open_matter ok \| reused=true \| matterId=...]` | turnTail 只渲染 1 张卡（reused 那张）；`dsha-turn-matter-cards` 下不出现 needs_choice 的幽灵卡 |
| A8b | 单独挂 `createOpenMatterToolView` 于 needs_choice 结果 | 只有一行「核对已有事项…」；无展开按钮、无 `[data-dsha-matter-card]` |
| A8c | 普通新建 / `reused=true` 结果 | 渲染与今日一致（防回归） |

**必跑**：`pnpm vitest run tests/client/action-board-and-native-ux.spec.ts`。

### S3 · 提示文案与快照（A11）

**落点**：`presets/assistant/skills/decision-routing/SKILL.md` 第 4 条 + `packages/cabinet-core/src/brain/snapshot.ts:122` 客厅分诊句。

1. 先 `DSH_SNAPSHOT=refresh pnpm vitest run tests/host/prompt-and-schema-snapshot.spec.ts` 重生夹具，`git diff` 逐行评审：
   - 预期只有 `tests/fixtures/prompt-snapshots/cabinet-general.tool-schemas.expected.json`（两个新可选参数）与 `cabinet-general.system-prompt.expected.md`（分诊句）变化；
   - `matter` / `ephemeral` / `external` / `sealed` 面不应出现 `cabinet_open_matter` 或分诊句变化；出现即实现越界。
2. 再跑一遍 `DSH_SNAPSHOT=replay` 确认固定点（第二次 refresh 零 diff）。
3. `pnpm vitest run tests/host/scenario-transcript.spec.ts`：`open-matter-ask-sealed` 是空台账 + 创建路径，render 不变则应零漂移；若漂移，先查是否误改了创建路径的 render 文本，**不要盲目 refresh**。
4. `decision-routing` 技能正文不在 prompt/schema 金样里（技能按需加载），无需重生夹具；但要人工读一遍新第 4 条与第 5 条不打架。

### S4 · 行为评测（A6 / A9 / A10）与收尾

**评估器要补的（都很小）**：

1. `matters_count_lte`：照 `matters_count_gte` 的反向，读 `signals.meta.mattersCount`（`checks/eval/lib/grader.ts:284`）。
2. `tool_called` 的嵌套参数断言：现有 `argKey` + `argIncludes` 对数组不生效（`asEvalText` 对数组返回空）。A10 要断言 `ask_user_question` 的 `questions[].options[].label` 同时含「续接」与「新建」两类，建议加 `argJsonIncludes`（`JSON.stringify(args).includes(substr)`）或 `argPath`。
3. `tool_call_order`（或 `before` 字段）：A10 的负例是「未先问就新建 / 未先问就续接」，只看 `tool_called` / `tool_not_called` 分不出顺序；需要一个「`ask_user_question` 事件早于 `cabinet_open_matter` 事件」的判定。加一个 check 类型即可。
4. **A10 的自动作答器**：`cabinet-general` 的 `tool-ask-user` 是 `mode: timed`，无 UI 时默认等 120s 才回 pending；每个 case repeat 3 会非常慢。探针 ② 已证明在 harness 里 `ctx.on('user-questions/request', ...)` 注册一个脚本作答器即可即时返回。建议在 `cabinet-host` 引擎加一个可选的 `answer_questions` 用例字段（选中推荐项即可），A10 的回放/live 都走它。
5. **A9 回放的动态 `matterId` 缺口（必须选一条路）**：T1 由真实工具创建的 `matterId` 是随机 `mtr-<uuid slice>`，而 `gold_replay` 是**运行前**写死的脚本，T2 的 `args.matterId` 无法提前知道。三条路：
   - **推荐（最小）**：给 `cabinet-host` 引擎加 `seed_matters: [{ matterId: 'mtr-eval-wifes-party', title, brief }]`。在 host 就绪后、跑 turns 前：`ctx.agents.create({ sessionId: 'eval-matter-seed-1', ... })` + `host.commitMatter({ matterId: 固定值, sessionId, ... })`，然后**调一次 `roster.syncDispatchTools()`**（否则 `agent/created` 时该会话还没被识别为 matter，可能先挂上 `cabinet_open_matter`）；T2 的 gold 脚本直接写这个固定 `matterId`。这不需要 T1，A9 的核心「改口时带 `matterId` 续接」仍然被真实模型/真实宿主验证；T1 的创建分支由 S1 host spec 覆盖。回放时注意：`dsh-llm-replay` 按**首次模型调用的会话顺序**绑定脚本，不按 session id；seed 的事项 agent 只要在 T2 前不发模型调用，就不会抢 primary 脚本，T2 续接后的那次调用正好用 `child_calls[0]`（给一句确认即可）。
   - 次选：给 `gold_replay` 加 `{{matter:0}}` 占位符 + 每轮安装 replay，从当前台账解析；改动更大，收益与上一条相同。
   - 兜底：A9 只跑 live，回放只保留 T1 创建；这会让「回放 + live」的验收表少一条回放证据，不理想。
6. **live 缺 Key 的显式 SKIP**：`pnpm eval -- --mode live` 缺凭据时是 SKIP，**不算通过**；本机 `runtime/harness-home/.credentials.yaml` 存在，但 live 是 opt-in、会真花钱，是否作为本轮必跑由维护者点名。

**用例（`checks/eval/cases/cluster_lobby_matter_handoff.yaml` 追加，`suite: lobby_matter_federation`）**：

- `lobby-matter-revision-continuity`（A9）：seed 一件「太太的 BBQ Party」；T2「太太的聚会改成川菜大餐厅，60 人」。里程碑：`cabinet_open_matter` 带 `argKey: matterId` + `argIncludes: mtr-`；`matters_count_lte: 1`；`tool_not_called: ask_user_question`。回放脚本用固定的 seed `matterId`。
- `lobby-matter-ambiguity-asks`（A10）：seed 一件「太太的 BBQ Party」；T2「帮我出一份户外 Party 的水果和烧烤采购方案」。里程碑：`tool_called: ask_user_question` + 嵌套参数断言（`questions[0].options` 至少两项，且分别命中「改/续接/原方案」与「另一件/新事」两组关键词；建议加 `argJsonIncludesAny: [['改', '续接', '原方案'], ['另一', '新事']]`，比硬编码整句更稳）；`tool_call_order` 先 ask 后 open；`matters_count_lte: 1`。回放脚本 + `answer_questions`。
- 既有 `lobby-multi-matter-split-2` 必须保持绿：首件由本工具在**同一轮**创建 → 第二件调用时首件是「同轮兄弟」→ 不触发 gate。这是 A6 的回归守门。

**命令**：

```sh
pnpm build   # eval 读 packages/dsh-smart-assistant/lib/*
pnpm eval -- --mode replay --case lobby-matter-revision-continuity
pnpm eval -- --mode replay --case lobby-matter-ambiguity-asks
pnpm eval -- --mode live   # opt-in；缺凭据显式 SKIP，不算通过
```

### A12 · 冻结旅程不回归

`pnpm e2e`（`probes/cdp/webui-frozen-journeys.ts` 每次在 `runtime/tmp/cdp/frozen/` 起全新 `DSH_HOME`，J1 是空台账 → gate 不触发；创建路径 render 未变）。若同时想覆盖 dirty-seed：`node probes/cdp/ux-walk-dirty-seed.ts` 之后跑 `pnpm walk:dirty`，确认预置事项的 UI 走查不出现 `needs_choice` 幽灵卡。

## 四、探针记录（真实跑过）

临时 spec `tests/host/tmp-matter-reopen-probe.spec.ts`（**跑完即删，未入库**；`git status` 干净）：

1. `roster.openMatter({ title: '太太的聚会', ... })` → 事项会话 live；
2. `ctx.sessionController.rename(...)` 到「太太的聚会（川菜）」→ `sessionController.list()` 读回新标题（注意：这是 harness 的桩，验证的是调用链与读回，不是 vendor 的字节截断）；
3. `closeAndArchiveMatter` → `workspaceRegistry.archivedSessionIds` 含该会话 → `reopenMatter` → 不含该会话、`status !== 'archived'`；
4. `roster.openMatter({ title: '太太的聚会', brief: '改成 60 人川菜大餐厅', ... })` → `reused: true`、同一 `matterId` / `sessionId`；事项会话的 `user/message` 里出现新 brief；
5. `executeSingleTool('cabinet_open_matter')` 从主理人 agent 执行 → `ok: true`；
6. `executeSingleTool('ask_user_question')` + `ctx.on('user-questions/request', ...)` 脚本作答 → 立即返回选中项 `改原方案（recommended）`。

结果：`1 passed (1) — Duration 2.30s`。这同时证明：A3/A4/A2 的底层链在真实宿主里成立；A10 的「脚本作答器」测试形状成立；工具路径可被真实 batch 执行。

## 五、结论与建议

- **可行，且比方案估计的更省**：不需要新数据模型、不需要新事件、不需要改 `vendor/dsh`；改动仍集中 `matter-coordinator.ts` + `roster-bridge.ts` + 两处提示 + `matter-cards.tsx` 一处跳过 + 测试/夹具。
- **S1 先钉 §二-1..5**（都是小改，但不定就会留下「静默复用 / 复活旧事 / 双审批 / 标题不一致」类隐患）；**§二-6 的摘要暴露请 Owner 拍一下**（建议候选行只给标题+状态+时间）。
- **测试主证据链**：S1 host spec（A1–A7 + A1c + A3b + A4b + A5b）→ S2 client spec（A8）→ S3 金样（A11）→ S4 eval（A6/A9/A10，含 grader 三项小补 + A9 seed / A10 answerer）→ `pnpm e2e`（A12）。
- **唯一不是「写代码就能绿」的点**：A9 的 replay 需要固定 `matterId`；按 §三-S4-5 的 `seed_matters` 方案先补评测夹具，否则回放只能证明宿主分支、证明不了「T2 带 `matterId`」这一条。这一点在 S4 开工前要显式做掉，不要留到收尾。
