---
status: 已结
opened: 2026-12-09
---

# 收口：事项改口连续性——先查、拿不准就问、没有才新开

> 立卡：2026-12-09 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：是
> 收口：2026-12-09 ｜ 结论：S1a/S1b/S2/S3/S4 全部落地；`pnpm check` 622/622 + 17 gates、`pnpm e2e` 12/12、两条新 eval replay/live 均 3/3；`vendor/dsh` 零改动。
> 审查：agent — host spec 8/8（5 条负控实跑见红）、client 24/24、金样 refresh/replay 两次零 diff、场景转录 5/5、eval replay/live 3/3、`pnpm check` + `pnpm e2e` 全绿。
> 审查：user — 维护者 2026-12-09 确认按当前实现与证据收口并归档（未另记实机走查）。
> 来源：人类维护者 2026-12-09 指着实机左栏指出「太太的 BBQ Party / 户外 Party 采购 / 芭比主题派对 / 太太聚会改川菜」其实是一件事的多次变化，要求「确信不了就反问用户、没有的才是新的、框架不必大动干戈」，并授权 Owner 判断方案后立卡落地。
> 调研：[261209-matter-revision-continuity.md](../research/261209-matter-revision-continuity/261209-matter-revision-continuity.md)（根因、DSH 能力盘点、否决方向、Owner 裁决）。
> 可行性复核与测试设计：[feasibility-and-test-plan.md](../research/261209-matter-revision-continuity/feasibility-and-test-plan.md)（2026-12-09：DSH 机制逐项核实 + 真实宿主探针 + S1–S4 测试矩阵；无阻断项，6 个实施细节与 A9 replay 缺口见该文 §二、§三）。

**问题与期望结果：** 主人对同一件事改口时，主理人总是新开一张事项卡（真实台账 13 张卡 ≈ 6–7 件事），左栏一排「同样有效」的卡，分不清哪版是现行方案。期望：主理人立项前先对照已有事项；明显是同一件事就续在原事项里（标题随现行方案更新、旧方案标「已被取代」）；拿不准就用原生选项芯片问主人一次；对不上才新开。
**当前情况：** 已落地并归档（2026-12-09）；实现与证据见 `## 切片台账`。
**未决问题：** 无产品层未决项（三项开放点已由 Owner 裁决，见调研 §七）。
**下一步：** 已收口：2026-12-09 归档；实现与证据见状态行、验收标准与切片台账。

## 外部结果三要素

- **触发**：主人在客厅或分话题里说出一件已有事项的改口 / 补充（「太太的聚会改成郊外露营」），或说出一件与已有事项似像非像的事（「户外 Party 采购方案」）。
- **主人得到**：明显同一件事 → 不新增卡，原卡标题变为「太太的聚会（郊外 Camping）」，客厅一行安静回执，旧交付自述「已被取代」不再冒拍板项；似像非像 → 客厅出现一道原生选项题（推荐项预高亮），一键选「改原方案 / 在原方案上补充 / 另起一件新事」；全新的事 → 照旧新开，不被打扰。
- **完成条件**：`## 验收标准` 全部满足；`pnpm check` 全绿；`vendor/dsh` 零改动；多事项隔离 note 就地更新。

## 已知与未决

- **根因（已证）**：① 主理人系统提示按会话冻结（`brain-hooks.ts` `getOrFreezeSnapshot`），快照不含事项清单，模型立项时看不见台账；② `matter-coordinator.ts` `runOpenMatter` 只在规范化标题全等时复用；③ 「改川菜」与「改 Camping」同一 `originSessionId` 仍被拆开。
- **可复用的现成能力（已证）**：原生 `tool-ask-user` / `ui-user-questions`（`cabinet-general` 工具 schema 快照已含 `ask_user_question`）；`runOpenMatter` 复用分支（followup 转交 + 污点继承 + `reused: true`）；`reopenMatter`；原生 `sessionController.rename`；交付物契约识别 `superseded` / 「已被…取代」；`compaction-basic`（dev profile 已组装）。
- **历史 ADR 与否决边界核对**：已读 [`docs/contracts/product.md`](../../../docs/contracts/product.md) P1 与 [`data-model.md`](../../../docs/contracts/data-model.md) 直链的 [多事项隔离](../../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md)（Clean Handoff、禁 fork 客厅——本方案续接的是同一事项自身会话，不跨事项，不触碰）与 [普通用户 UX](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)（「主场随口补充复用活跃事项」——本方案是其泛化）；[`notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md) 否决左栏树状连线与自造拍板组件——本方案不改侧栏、拍板全走原生 `ask_user_question`，未踩线；[`_backlog/triggers.md`](../../triggers.md) 无相关触发行。

## 方案与取舍

**一个概念**：「事」= 一张卡 = 一个原生会话；改口与补充都发生在这件事的会话里，旧方案以交付物「已被取代」留档可读。不引入「版本 / 线索」第二个词。

1. **`cabinet_open_matter` 新增两个可选参数**（`roster-bridge.ts` schema + execute）：
   - `matterId`：续接已有事项。未归档 → 走现有复用分支；近 30 天归档 → 先 `reopenMatter` 再复用。同时传入且不同于现名的 `title` → 原生 `rename` + 同步 `MatterRecord.title`。未知 `matterId` → 返回错误并附候选清单。
   - `asNew: true`：已对照清单，确认新建。
2. **候选门控只加在模型工具路径**：两参数都没传、标题不全等、且存在可比对事项时，不立项，返回 `[cabinet_open_matter needs_choice | candidates=N]` + 每件一行（`matterId` / 标题 / 状态 / 最近更新；是否带一句话摘要待 Q1，建议不带，未归档 + 近 30 天归档，按更新时间取前 15）。渲染指令三句：明显同一件 → 带 `matterId`；明显新 → 带 `asNew: true`；拿不准 → `ask_user_question` 问一次（推荐项第一）再调用。`POST /api/cabinet.matter create`（主人亲手新建）与直接调 `openMatter` 的路径**不受门控**。
3. **同轮兄弟排除**：同一来源会话、本轮内由本工具新建的事项不进候选（轮次起点复用 `MatterCoordinator.onTurnStart`），保证「客厅一拆多」不多一次往返。
4. **提示文案**：`decision-routing` 第 4 条改写为「先查、拿不准就问、没有才新开」，补一句改口替换原方案时把旧交付包状态行写为「已被 `<新交付目录>` 取代」；`snapshot.ts` 客厅分诊句同步（不再要求「确切标题」）。
5. **客户端**：`matter-cards.tsx` 的 turnTail 选择器与 `cabinet_open_matter` toolview 识别 `needs_choice` 结果头——不画 MatterCard，只画一行「核对已有事项…」。
6. **不做**：数据模型字段、侧栏改造、存量迁移、模型可调的归档工具、`tool-session-query` 挂载、宿主启发式合并（理由见调研 §五、§七）。

## 落地计划（2026-12-09 细化）

> 依据：[可行性复核与测试设计](../research/261209-matter-revision-continuity/feasibility-and-test-plan.md)。S1 动源码前先钉死 6 条语义，避免静默复用、复活旧事、双审批与标题不一致。

1. **标题全等优先于 `asNew`**：先按规范化标题全等找现有事项；命中即复用（render 明示 `reused`），`asNew` 只在该步未命中时生效。禁止「模型说新建、宿主却复用」的无声矛盾。
2. **`matterId` 与 `asNew` 同传 → `ok: false`**，错误说明二选一；不产生任何写。
3. **`matterId` 同样执行 30 天窗口**：超窗返回错误并提示主人从左栏「已归档」恢复，不复活。
4. **改名用被接受的标题回写**：`resolveAgent` → 原生 `rename` → 用返回的 `title` 同步 `MatterRecord.title` 与工具结果；宿主测试桩同步回传该值。
5. **Lite-IFC 预判（已拍板：做）**：`wouldGateOpenMatter()` 纯谓词放协调器；`ifc-hooks` 在跨席检查前调用，会被门控或带 `matterId`（续接不派单）的调用跳过审批。
6. **候选行字段（已拍板：不带摘要）**：只给 `matterId` / 标题 / 状态 / 最近更新；摘要不进客厅，避免把事项结论带回未染污的上下文。

**门控位置**：`wouldGateOpenMatter()` 只在 `roster-bridge` 的 `cabinet_open_matter` execute 里调用；`MatterCoordinator.openMatter` 负责 `matterId` 续接与 `asNew` 语义，但**不做门控**。`POST /api/cabinet.matter create` 与测试里直接调 `roster.openMatter` 的路径不受影响。

**同轮兄弟**：按来源会话 keyed 的 `Set<matterId>`，本工具新建事项时写入；`onTurnStart` / `onTurnEndCleanup` / `onSessionDisposed` 清理。只排除「本轮由本工具新建」的事项；复用的既有事项仍是下一件的候选。

**候选清单**：读 `host.getMatters()` 内存态；未归档 + 近 30 天归档（按 `updatedAt`）；按 `updatedAt` 倒序取前 15；排除同轮兄弟；结果头 `[cabinet_open_matter needs_choice | candidates=N]`。

**A9/A10 回放形状**：`seed_matters` 只在非 live 模式生效，配合 `replay_turns` 只跑改口那一轮；live 保留两轮（T1 立项、T2 改口）。`answer_questions` 自动选推荐项，避免 `mode: timed` 空等 120s。A9 回放脚本走「先无参调 → `needs_choice` → 再带 `matterId` 调」两步，同时钉住门控与续接。

**施工顺序与停点**：S1a（宿主核心 + host spec 先红后绿）→ S1b（Lite-IFC 预判）→ S2（客户端）→ S3（提示与金样）→ S4（评测、文档、note、全量）。每片达标即提交锚点；S3 的金样 diff 逐行评审后才接受。

## 测试资产清单

| 资产 | 台阶 | 失败类 | 负控（怎么看到红） | 命令 |
|---|---|---|---|---|
| `tests/host/matter-revision-continuity.spec.ts` | 2 行为 spec | gate / persistence / lifecycle | 去掉门控、`matterId` 分支或 rename 回写，对应用例变红 | `pnpm vitest run tests/host/matter-revision-continuity.spec.ts` |
| `tests/host/ifc-taint-hardening.spec.ts`（回归，不加新用例） | 2 | gate | 去掉 S1b 预判 → A1c 出现空审批 | 同文件与新 spec 同跑 |
| `tests/host/cabinet-routes.spec.ts`（回归） | 2 | gate 越界 | 把门控放进 `openMatter` 本体 → 路由用例红 | `pnpm vitest run tests/host/cabinet-routes.spec.ts` |
| `tests/client/action-board-and-native-ux.spec.ts`（扩 A8a–A8c） | 2 客户端 | browser | 去掉 `needs_choice` 跳过 → 幽灵卡出现 | `pnpm vitest run tests/client/action-board-and-native-ux.spec.ts` |
| `tests/fixtures/prompt-snapshots/cabinet-general.{tool-schemas,system-prompt}.expected.*` | 5 组装转录 | prompt/schema | 改 schema 不 refresh → 快照红；refresh 后逐行评审 | `DSH_SNAPSHOT=refresh …` → `DSH_SNAPSHOT=replay …` |
| `tests/host/scenario-transcript.spec.ts`（回归） | 5 | 多轮转录 | 空台账场景不应漂移；漂移先查原因，不盲目重录 | `pnpm vitest run tests/host/scenario-transcript.spec.ts` |
| `checks/eval/lib/grader.ts`（`matters_count_lte` / `tool_call_order` / `argJsonIncludesAny`） | 评测 | 断言能力 | 旧 grader 跑新例 → A10 顺序与边界不可判 | 由 eval 用例间接验证 |
| `checks/eval/lib/harness-adapter.ts`（`seed_matters` / `replay_turns` / `answer_questions`；rename 桩回传 accepted title） | 评测 | 评测底座 | 删 seed → A9 回放退化为新建；删 answerer → A10 空等 | `pnpm eval -- --mode replay --case …` |
| `checks/eval/cases/cluster_lobby_matter_handoff.yaml`（+2 例） | 评测 | 模型行为 | 去掉门控或续接 → 里程碑红 | `pnpm eval -- --mode replay --case lobby-matter-revision-continuity` |
| `probes/cdp/webui-frozen-journeys.ts`（A12，不改） | 4 浏览器 | browser | J1 空台账；dirty-seed 走查出现 `needs_choice` 幽灵卡即红 | `pnpm e2e` |

## Note 计划

**不新建 note**（规则 11 owner-first）：[多事项上下文隔离](../../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md) 拥有「一事一卡一会话」这个决定，本次就地扩写，不建重复：

- `## Decision` 增一段「改口连续性」：候选清单进工具结果、`matterId` 续接、`asNew`、30 天窗口、原生 `ask_user_question` 问一次、改名用 accepted title、门控只在模型工具路径。
- `## Alternatives considered` 增 5 条：版本链/`threadId`、清单进冻结系统提示、挂载 `tool-session-query`、宿主启发式合并、每次改口新开会话。
- `## Negative knowledge` 增 5 条：门控不得进 `openMatter` 本体、同轮兄弟必须排除、`needs_choice` 不得画卡、rename 必须回写 accepted title、候选行不带摘要（Clean Handoff）。
- `## Testing` 增新 host/client/eval 资产指针。

`docs/contracts/product.md` P1 同步一句现态合同（改口走 `matterId` 续接、拿不准用原生选项题问一次、对不上才新开），不写决策理由。该页已链本 note，Gate 16 无需新增入链。收口卡 `去向：implemented` 指向该 note。

> 若 Q4 选择新建专用 note：落 `notes/implemented/feature/2026-12-09-matter-revision-continuity.md`，与 owner note 双向交叉链接，`product.md` 决策正本行补链，并跑一次取代巡检。

## 验收标准

| # | 行为 | 类 | 输入 / 状态 | 通过信号 | 反例 / 互补态 | 证据 owner |
|---|---|---|---|---|---|---|
| A1 | 有可比对事项时不盲建 | 确定性 | 已有 1 件未归档事项；工具调用不带 `matterId`/`asNew`、标题不全等 | 结果头 `needs_choice`，含该事项一行；`matters.json` 条数不变；无新会话 | 无任何事项时同样调用 → 直接新建（门控不触发） | host spec（工具路径，扩展 `tests/host/ifc-taint-hardening.spec.ts` 既有转交用例夹具或同目录新 spec） |
| A2 | `matterId` 续接 = 现有转交链 | 确定性 | A1 后带 `matterId` 再调 | `reused: true`；同一 `sessionId` 收到 followup；来源污点继承；事项条数不变 | 未知 `matterId` → 错误 + 候选清单，不新建 | 同上 |
| A3 | 续接时改名 | 确定性 | 带 `matterId` + 新 `title` | 原生会话标题与 `MatterRecord.title` 同为新名 | `title` 与现名相同 → 不调 rename | 同上 |
| A4 | 续接近期归档事项 | 确定性 | 事项已归档 ≤ 30 天 | 先恢复（状态回 `archivedFromStatus` 路径、会话反归档）再转交 | 归档 > 30 天 → 不在候选清单 | 同上 |
| A5 | `asNew` 新建 | 确定性 | 有事项时带 `asNew: true` | 新建事项与会话，行为与今日新建一致 | — | 同上 |
| A6 | 同轮一拆多不被拦 | 确定性 | 同一轮同一来源会话连续两次新建（第一次无事项） | 第二次直接新建，不出 `needs_choice` | 下一轮再立无关事项 → 第一件进候选 | 同上 + eval `lobby-multi-matter-split-2` 回放仍绿 |
| A7 | 主人亲手新建不受门控 | 编排 | 有事项时 `POST /api/cabinet.matter create` | 直接新建 | — | `tests/host/cabinet-routes.spec.ts` |
| A8 | `needs_choice` 不出幽灵卡 | 编排 | 客厅一轮内含 `needs_choice` 结果 + 随后的续接结果 | turnTail 只渲染续接那张卡；toolview 对 `needs_choice` 只出一行核对态 | 普通新建 / `reused=true` 渲染不变 | `tests/client/action-board-and-native-ux.spec.ts` |
| A9 | 明显改口时续接而非新建 | 模型 | eval：回放 seed 一件「太太的 BBQ Party」；live 两轮（T1 立项、T2「改成川菜大餐厅，60 人）」 | T2 以 `matterId` 续接（原生标题全等复用亦可）；事项数不增 | T2 新建第二件 / 全程不续接 → 失败；普通澄清提问不算负例 | `lobby-matter-revision-continuity`：`tool_called` 带 `matterId` + `matters_count_lte: 1`；replay 3/3 + live 3/3 |
| A10 | 似像非像时问一次 | 模型 | eval：预置两件相似事项（「太太的 BBQ Party」「销售团队年终 Party」），一轮不明所指的「聚会水果和烧烤采购」请求 | 先调 `ask_user_question`，选项同时含两件标题与「另一件新事」；作答后并入选中事项，事项数不增 | 未问就选一件 / 未问就新建 / 问后仍新建 → 失败 | `lobby-matter-ambiguity-asks`：`tool_called`（选项含两件标题）+ `tool_call_order`（先问后提交）+ `matters_count_lte: 2`；replay 3/3 + live 3/3（首次 2/3，重试后 3/3） |
| A11 | 提示与 schema 快照一致 | 编排 | — | prompt / tool-schema 快照夹具随本次文案重生且评审过 diff | — | `tests/host/prompt-and-schema-snapshot.spec.ts` |
| A12 | 冻结旅程不回归 | 编排 | — | 12 条真浏览器旅程全绿（J1 客厅立项在空台账下不触发门控） | — | `pnpm e2e` |

人判断：维护者 2026-12-09 确认按当前实现与 live/replay 证据收口；未另记实机走查，产品口味如需再调另开卡。

## 切片台账

| 切片 | 范围与交付物 | 测试资产 | 状态 | 验收与证据 |
|---|---|---|---|---|
| **S1a · 宿主门控与续接** | `matter-coordinator.ts`（`wouldGateOpenMatter`、`matterId` / `asNew`、候选清单、同轮兄弟、rename / reopen / 30 天）、`roster-bridge.ts`（schema、execute、render） | `tests/host/matter-revision-continuity.spec.ts`（A1/A1b/A2/A3/A3b/A4/A4b/A5/A5b/A6/A7） | 已验收 | 新 spec 8/8 绿；`ifc-taint-hardening` / `cabinet-routes` / `coordinator-failure-matrix` 34/34 绿；负控 5 条（见下）均跑红 |
| **S1b · Lite-IFC 预判** | `ifc-hooks.ts` + `wouldGateOpenMatter` 接线 | 同 spec A1c | 已验收 | 被门控的外部 `initialSeat` 不产生审批；`asNew` 重试稳定出一次 `ask`；`matterId` 续接不出审批 |
| **S2 · 客户端选择器** | `matter-cards.tsx`：turnTail 跳过 `needs_choice`，toolview 只画一行核对态 | `tests/client/action-board-and-native-ux.spec.ts` A8a–A8c | 已验收 | 24/24 绿；turnTail 只渲染续接那张卡；toolview 一行「核对已有事项…」无展开钮；普通 / `reused` 不变 |
| **S3 · 提示文案与快照** | `decision-routing/SKILL.md` 第 4 条、`snapshot.ts` 客厅分诊句、prompt/schema 夹具 | 快照 spec + 场景转录 | 已验收 | refresh 8/8、replay 两次零 diff；仅 `cabinet-general` 三个夹具漂移（tool schema + 分诊句 + request header）；场景转录 5/5 不漂；负控「旧 schema 金样跑 replay」实测红 |
| **S4 · 评测、文档与 note** | grader `matters_count_lte` / `tool_call_order` / `argJsonIncludesAny`、harness `seed_matters` / `seed_matters_live` / `replay_turns` / `answer_questions`（含 `continue` 模式）、workspace contract `ignored_prefixes`、eval 2 例、`product.md` P1、owner note 就地扩写 | `cluster_lobby_matter_handoff.yaml` + grader/harness/workspace-diff + host/client spec 回归 | 已验收 | replay 三例（含 `lobby-multi-matter-split-2`）全绿；live A9 3/3、A10 3/3；`pnpm check` 622/622 + 17 gates；`pnpm e2e` 12/12；维护者确认收口 |

### 负控记录（实际跑红，2026-12-09）

| 用例 | 临时破坏 | 观察到的红 |
|---|---|---|
| A1 | 工具 execute 里的 `wouldGateOpenMatter` 调用改成恒 `needsChoice: false` | `expected undefined to be true`（新建而非 `needs_choice`） |
| A6 | 删掉候选清单里的同轮兄弟过滤 | `expected true to be undefined`（第二件被门控） |
| A3b | `forwardMatterUpdate` 用入参 `renameTo` 代替原生返回的 accepted title | 记录标题仍是入参（含控制字符），未采用 accepted title |
| A4b | 关掉 30 天归档拒绝分支 | 超窗 `matterId` 被复活，`error` 变 `ok/reused` |
| A1c | 去掉 `ifc-hooks` 的预判跳过 | 被门控的调用先出 `ask` 而非 `allow` |
| A8a | 去掉 turnTail 选择器里的 `needs_choice` 跳过 | `needs_choice` 结果被画成第二张幽灵卡 |
| A11 | 保留旧 `cabinet-general.tool-schemas.expected.json` 跑 replay | schema 金样与真实工具面不一致，快照用例红 |

## 已拍板（2026-12-09）

| # | 决策 | 结论 | 落地含义 |
|---|---|---|---|
| Q1 | 候选行是否带一句话摘要 | **不带**（只给标题/状态/最近更新） | 结果行不含摘要；A1 断言结果含 `matterId` 与标题、不含事项摘要文本 |
| Q2 | S1b Lite-IFC 预判 | **做** | `ifc-hooks.ts` 在跨席检查前调 `wouldGateOpenMatter`；带 `matterId` 或被门控的调用跳过审批；补 A1c |
| Q3 | 本轮跑 `pnpm eval -- --mode live` | **跑**（若本机凭据可用；缺 Key 显式 SKIP，不算通过） | A9/A10 必须带 live 结果；若凭据不可用，卡记「未取」并不得翻 `可关闭：是` |
| Q4 | note 落点 | **就地扩写**多事项隔离 note | 不新建 note；补决定段、5 条备选、5 条负知识与测试指针 |

## 风险

- **模型绕过门控盲传 `asNew`**：A9 以「事项数 = 1 且带 `matterId`」钉住；渲染文案要求先比对。
- **快照夹具与回放转录漂移**：工具 schema 变化必然改 `tests/fixtures/prompt-snapshots/*`；`open-matter-ask-sealed` 场景在空台账下不触发门控，转录应不变——若变了先查原因，不盲目重录。
- **dirty-seed 浏览器走查**：`probes/cdp/webui-ux-walk.ts --dirty-seed` 预置事项后若有工具立项步骤，会进入 `needs_choice`；S4 跑一次确认，必要时让回放脚本带 `asNew`。
- **A9 回放绑定顺序**：seed 的事项会话在 T2 前不得发模型调用，否则会抢 primary 脚本；每轮跑完看 `assertConsumed`，不足即显式红。
- **live T1 不立项**：T1 提示必须足够「重」以触发 `cabinet_open_matter`；里程碑同时钉 T1 调用，若模型判断不立项，暴露的是提示问题，不是宿主问题。
- **Q1 选带摘要**：机密事项的结论可能进入客厅；至少对 `confidentialRead` 的事项省略摘要，并补污点断言。
- **Q2 选不做**：按 `report-bug` 建 BUG 卡记录「空审批卡」，不得把它当已修。

## 关闭条件

`## 验收标准` 全部满足、`## 切片台账` 全行 `已验收`、审查已记（agent 语义自审 + 维护者实机人判断）、多事项隔离 note 就地更新并由 `docs/contracts/product.md` 入链后，翻 `可关闭：是` 并同变更归档；同时把调研题名页的消费者行改为历史消费者并整目录归档。
