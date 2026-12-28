---
topic: 左栏「幕僚角色」三席点击后右侧反馈差异的实机取证与源码根因分析
intent: 厘清 机要秘书 / 调研与情报官 / 财务与数据官 点入后右侧主画布、顶栏与右栏成果速览出现差异的五层机制，区分有意能力差异与体验/数据断层，供后续决策是否立项修整
---

# 左栏「幕僚角色」三席点击后右侧反馈差异调查

> 取证现场：2026-12-28 运行中 dev 实例 `http://127.0.0.1:53707`（只读探测 `pnpm diagnose --live`、`pnpm diagnose --cabinet`、`pnpm diagnose --json/--markdown` 与 `GET /api/cabinet.state`）；本文仅做调研与根因记录，不修改生产代码、不立实施卡。

## 一、一句话结论

点击左栏「幕僚角色」主行进入的是该席位的**独立 1v1 根会话**（`seat.currentSessionId`），而不是它在各事项里执行的子代理子会话（`MatterRecord.specialistChildren[seatId]`）。右侧反馈的显著差异由 **5 层机制叠加**造成——其中最剧烈的视觉落差来自 **`blank=true` 与 `blank=false` 的整屏渲染模式切换**（`财务与数据官` 因默认启用的例行任务跑过 1 轮而脱离空白态，另外两席仍停在 `hero` 模式且顶栏/双 Tab 被整行隐藏），叠加**右栏「成果速览」的窗口截断与作者归属缺口**（0 / 1 串标 / 4 份）。这既包含预设档位的有意区分，也暴露出明显的体验自相矛盾（左栏写着在办事项 `1 ▾ / 3 ▾`，点进去却提示「还没接到过任务」）。

## 二、运行态三席对照表（2026-12-28 dev 实例实测取证）

| 维度 | 机要秘书 (`secretary`) | 调研与情报官 (`research`) | 财务与数据官 (`finance`) |
|---|---|---|---|
| **预设与密级** | `cabinet-general` / `confidential` | `cabinet-external` / `internal` | `cabinet-sealed` / `confidential` |
| **左栏副标题与计数按钮** | `运营团队大型活动策划`（`1 ▾`） | `太太聚会：上海火锅 32 人...`（`3 ▾`） | `太太聚会：上海火锅 32 人...`（`7 ▾`） |
| **左栏拖拽分栏 `canDrag`** | `false`（`blank === true` 被拦截） | `false`（`blank === true` 被拦截） | `true` |
| **1v1 根会话 ID** | `session-519c761e-e785-4dce-b696-4b50bd2a4064` | `session-8d0d4be0-21e5-4c89-8429-eba2ec2a2b98` | `session-85015704-cbb5-4eed-8215-d68c2211b00f` |
| **根会话事件 / 轮数 / `seatBlankById`** | `totalEvents=13` · `turns=0` · `seatBlankById=true`（实际参与 1 活跃 + 3 归档事项，全在子代理中） | `totalEvents=62` · `turns=0` · `seatBlankById=true`（实际参与 3 活跃 + 4 归档事项，全在子代理中） | `totalEvents=54` · `turns=1` · `seatBlankById=false`（含 2026-11-30 例行任务 `[Routine: 桌台表格离线核验]` 完整 1 轮记录；另有 7 活跃 + 1 归档事项在子代理中） |
| **主画布形态（DSH `ConversationMainPanel`）** | `hero` | `hero` | `active` |
| **顶栏与双 Tab（`hideChrome: blank`）** | 整行隐藏（无标题、无 `← 私人主理人`、无 `在办 N 件事 ▾`、无 `对话 \| 进展与成果`；仅留右上角 `headerCorner`） | 整行隐藏（同左） | 完整显示（含 `← 私人主理人`、`在办 7 件事 ▾`、`对话 \| 进展与成果`） |
| **主区正文** | Hero 引导卡「机要秘书 还没接到过任务」+ `单独对话` 横幅 + 3 张通用开场卡 | Hero 引导卡「调研与情报官 还没接到过任务」+ `公网查证…` 横幅 + 3 张外联开场卡 | 直接展示 2026-11-30 例行核验对话流（无 Hero、无开场卡；边界说明与参与事项移入「进展与成果」Tab） |
| **右栏「成果速览」(`dsha-right-guide`)** | **0 份**（空态提示） | **1 份**（`会前预读 · 西南要不要加销售（3 页）`，但卡片署名竟为「财务与数据官」） | **4 份**（3 份自有核验包 + 1 份历史派单关联 `2026-12-03-rd-cost-roi`） |
| **右栏开合与 Tab 记忆** | 按 `dsh.sidebar-right.v1.<sessionId>` 独立存 `localStorage`，切席位可能一开一合或停在旧 Tab | 同左 | 同左 |
| **思考深度档（`effort-override`）** | `seat.yaml` 声明 `medium`，DeepSeek 仅支持 `low`/`high`，回落为 `low`（`seat_profile_medium_fallback_low`） | `high`（`seat_profile_high`） | `high`（`seat_profile_high`） |

## 三、五层根因逐层拆解

### 第 1 层（视觉落差最大）：双轨会话模型 × Routine 写入不对称 × DSH `blank/hero` 整屏切换

- **点主行进的是根会话**：`packages/dsh-smart-assistant/src/client/board/action-board.tsx:419`（`openRoleDirect`）调用 `contract/navigation.ts`（`openSeatDirectAndClose`），打开 `seat.currentSessionId`。
- **事项派活不写根会话**：`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts` 中的 `cabinet_ask` 经原生 `subagents` 派生隔离 `childSessionId`，从不向 `seat.currentSessionId` 写消息。因此只要用户没在 1v1 里亲自发话、也没有例行任务投递到该席位，根会话就一直是 `turns=0` / `blank=true`。
- **Routine 是造成 `finance` 唯一非空的原因**：`packages/dsh-smart-assistant/src/host/routine-coordinator.ts:761`（`runRoutineNow`）通过 `ensureSeatSession` 将例行任务直接派发进席位根会话。三席蓝图声明不对称：
  - `packages/dsh-smart-assistant/packs/executive-cabinet/advisors/finance/seat.yaml:32`：`inbox-finance-check` 默认 `enabled: true`（在 2026-11-30 触发执行了 1 轮，让 `finance` 变成 `turns=1` / `blank=false`）；
  - `packages/dsh-smart-assistant/packs/executive-cabinet/advisors/research/seat.yaml:30`：`weekly-intel-digest` 默认 `enabled: false`；
  - `packages/dsh-smart-assistant/packs/executive-cabinet/advisors/secretary/seat.yaml`：未声明任何 `routines`。
- **DSH 在 `blank=true` 下整行收起 Chrome**：
  - `vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationMainPanel.tsx:21-34` 依据 `summaryBlank` / `shellPhase` 将 `blank` 会话切到 `hero` 阶段；
  - `vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationHeader.tsx:26` 传入 `{ hideChrome: blank }`；
  - `vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationSession.tsx:111-157` 在 `hideChrome=true` 时隐藏整行标题、`conversation.session.header.actions`（`← 私人主理人`）、`conversation.session.header.utilities`（`在办 N 件事 ▾`）及 `对话 | 进展与成果` Tab 条（仅保留右上角 `headerCorner` 的右栏开关）；
  - `vendor/dsh/packages/client/ui-conversation/src/client/skeleton/DefaultConversationViews.tsx:34` 在 `blank` 态直接返回 `null`。
  - 同一机制也导致左栏 `isSessionDraggable`（`packages/dsh-smart-assistant/src/client/contract/role-projection.ts:276,356`）对 `blank === true` 的行禁用拖拽分栏（`secretary` / `research` 不可拖，`finance` 可拖）。

### 第 2 层（最刺眼的心智矛盾）：空白引导卡只看 `seatBlankById`，无视左栏已展示的活跃参与事项

- 左栏副标题与 `1 ▾ / 3 ▾ / 7 ▾` 来自 `packages/dsh-smart-assistant/src/client/contract/role-projection.ts:300`（`buildRoleBoardEntries`），它以 `MatterRecord.specialistChildren` 为持久主索引聚合活跃事项。
- 但点入后，`packages/dsh-smart-assistant/src/client/conversation/sidebar-slots.tsx:332,497`（`createHeroSeatChip`）只判断 `state.seatBlankById?.[seat.id] === true`，直接渲染 `dsha-specialist-onboarding`：「`<席位> 还没接到过任务`……`现在空白，是因为还没有人交办`」。
- 这与用户刚点击的左栏信息正面冲突；而且因为第 1 层的 `hideChrome: true` 把 `在办 N 件事 ▾` 和「进展与成果」一并藏掉了，用户点进 `secretary` 与 `research` 后看不到任何该席位正在参与的事项。

### 第 3 层（右栏「成果速览」0 / 1 串标 / 4 份）：双重数据截断与归属缺口

- **作用域未纳入 `specialistChildren`**：右栏「成果速览」（`packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx:275`）与「进展与成果」（`packages/dsh-smart-assistant/src/client/conversation/session-views.tsx:111`）共用 `packages/dsh-smart-assistant/src/client/contract/api.ts:595`（`scopeDeliverablesForSession`）。专席仅匹配 `i.authorSeatId === specialistSeat.id || scopedDelivSet.has(i.dir)`（后者只取当前可见 `dispatches` 的 `deliverableDir`），**未合并该席位经 `specialistChildren` 参与的事项成果**。
- **半数以上交付包没有 `authorSeatId`**：`packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts:80,164`（`listDeliverableBundles` / `parseDeliverableVerification`）仅在目录存在匹配的宿主核验回执或 `verification.json` 含 `authorSeatId` 时才返回作者字段。实测 19 份交付包中 **12 份 `authorSeatId = null`**，`chief` 4 份，`finance` 3 份（`2026-12-09-southwest-sales-pilot`、`2026-12-06-ai-ma-k4-cash-cap-recalc`、`2026-12-05-dev-ops-equipment-shared`），`secretary` 与 `research` 均为 **0 份**。
- **`recentDispatches` 硬截断到最后 10 条**：`packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts:408,582` 仅下发 `roster.getDispatches().slice(-10).reverse()`。当前 `dispatches.json` 共 33 条，前 23 条被截断出窗，直接导致：
  - **`secretary`（0 份）**：所有派单都在窗口之外，加上自身 `authorSeatId` 为 0 份 → 右栏为空。
  - **`research`（1 份，署名串标）**：仅剩 1 条带目录派单 `dsp-8cc50071-fae`（西南销售扩编），命中与 `finance` 共办事项的 `deliverables/2026-12-09-southwest-sales-pilot`；因该包由 `finance` 执行 `verify_deliverable` 生成回执，右栏在 `research` 名下显示的卡片署名却是「财务与数据官」。
  - **`finance`（4 份，含历史脏关联）**：3 份自有核验包 + 窗口内派单 `dsp-c0eda24a-d1a`（西南试点）带出的 `deliverables/2026-12-03-rd-cost-roi`（属 `BUG-1021` 修复前落盘的历史误归属；见 `host/matter-coordinator.ts:369` 与 `host/roster-bridge.ts:244,252` 现行守卫）。

### 第 4 层（右栏开合态随席位漂移）：DSH 按 `sessionId` 独立持久化布局

- 按 `vendor/dsh/packages/client/ui-sidebar-right/README.md:76`，右栏布局（展开/折叠、分栏、激活 Tab）以 `dsh.sidebar-right.v1.<sessionId>` 为键按会话独立写入 `localStorage`。
- 叠加 `headerCorner` 在 `hideChrome=true` 下仍可见，逐一点选 3 席时可能出现「上一席开着右栏，下一席突然合上」或停留在各会话上次各自打开的旧 Tab。

### 第 5 层（预设与配置层面差异）：有意区分与细部不齐

- **边界横幅文案不齐**：`packages/dsh-smart-assistant/src/client/conversation/sidebar-slots.tsx:487-495` 对 `cabinet-sealed`（离线核算）与 `cabinet-external`（公网查证）给出完整能力隔离说明，但对 `cabinet-general`（`secretary`）仅显示 4 个字「`单独对话`」。
- **开场白模板按档位区分**：`SPECIALIST_STARTERS`（`sidebar-slots.tsx:281,512`）为三档预设分别提供 3 张不同场景卡（`finance` 因 `blank=false` 未触发）。
- **思考深度档实际落点不同**：`secretary/seat.yaml` 声明 `reasoningEffort: medium`，但当前 DeepSeek 模型仅提供 `low` / `high`，`packages/dsh-smart-assistant/src/host/roster-bridge.ts:1128` 经 `effort-override` 回落为 `low`（`seat_profile_medium_fallback_low`）；`research` 与 `finance` 则稳定在 `high`。
- **左栏双入口语义分离**：点角色主行进入 1v1 根会话；点右侧 `1 ▾ / 3 ▾ / 7 ▾` 按钮则弹出 `NMenu`，直接跳进对应的暖纸 Matter 会话（不触碰 1v1 根会话）。

## 四、定性拆分：有意区分 vs 体验断层 / 数据缺陷

| 现象 | 定性 | 说明 |
|---|---|---|
| 按档位区分 `SPECIALIST_STARTERS` 开场白与 `cabinet-sealed` / `cabinet-external` 隔离横幅 | **有意设计** | 帮助用户首次点开不同专席时理解其安全边界与典型用途 |
| 点 `N ▾` 跳暖纸 Matter 会话 vs 点主行进 1v1 根会话 | **有意设计** | 遵循双轨隔离，避免左栏误点破坏事项上下文或懒建空会话 |
| `dsh.sidebar-right.v1.<sessionId>` 按会话独立记住右栏状态 | **上游特性** | DSH 原生按会话持久化布局；但在「角色列表切换」心智下易感突兀 |
| `cabinet-general` 专席横幅仅显示「单独对话」 | **细部不齐** | 与另外两档说明力度不一致，未交代通用协理档可读范围与无公网检索约定 |
| 已有 `1 ▾ / 3 ▾` 在办事项，点入 `secretary` / `research` 却提示「还没接到过任务」并藏掉顶栏 `在办 N 件事 ▾` | **体验断层（高优先）** | 空白态判定与左栏投影脱节，叠加 DSH `hideChrome: true` 让关联事项完全消失 |
| 默认 `enabled: true` 的 `inbox-finance-check` 自动写进 `finance` 根会话，令三席初始态分裂为 `active` vs `hero` | **体验断层** | 仅因一条后台例行试跑就改变了整个 1v1 会话形态、顶栏显隐与可拖拽性 |
| 右栏成果速览出现 `0` / `1（署名他人）` / `4（含历史误标）` | **数据缺口 / 缺陷** | `recentDispatches.slice(-10)` 窗口截断 + 12/19 交付包缺 `authorSeatId` + `scopeDeliverablesForSession` 未纳入 `specialistChildren` |
| `secretary` 声明 `medium` 回落为 `low` | **待核细节** | 依赖模型能力列表，属于策略回退；用户若期待秘书与情报/财务同档深度需知情 |

## 五、供拍板的候选改进方向（本轮仅调研，不立项）

1. **空白专席 Hero 感知 `roleEngagements`（解决最大认知冲突）**
   - 当 `seatBlankById[seat.id] === true` 但 `buildRoleEngagements(state, seat.id, ...)` 存在活跃参与事项时，不再显示「还没接到过任务 / 现在空白是因为还没有人交办」；改为说明「1v1 单独通道尚无直接对话，但已在 N 件事项中参与协作」，并在引导区内直接给出活跃事项入口与 `右栏查看过程` / `打开专事` 快捷方式（补齐 `hideChrome: true` 隐去的顶栏与「进展与成果」能力）。
2. **专席成果归属去窗口化与多席署名口径**
   - 宿主侧不再仅依赖 `recentDispatches.slice(-10)` 投影专席交付物；结合交付包持久元数据（`authorSeatId` / 协作席位列表）或按 `MatterRecord.specialistChildren` 聚合，明确「该席位主笔」与「该席位参与协作的事项成果」两类展示，避免把「财务与数据官」核验签名的包裸挂在「调研与情报官」名下显得像串标；历史脏派单 `dsp-c0eda24a-d1a` 是否清理另行确认。
3. **补齐 `cabinet-general` 横幅与梳理 Routine 会话落点**
   - 为 `cabinet-general` 专席补齐与另两档对等的能力边界文案；评估默认例行任务（`inbox-finance-check`）继续写入 `finance` 1v1 根会话是否符合预期，以及是否需统一明确「1v1 直聊通道」与「后台例行执行记录」的视觉区隔。
