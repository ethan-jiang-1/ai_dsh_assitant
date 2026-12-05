---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-427：8 件「等你拍板」里 5 件没有可拍板项——状态标签与操作面为空，用户被橙色提醒反复召回却无事可做

> 严重级别：P1（客厅唯一「需要你」信号失真：左栏橙色「等你拍板」长期挂着 5 件无事可做的事项，用户点进去既没有待决行也没有确认动作；奖励式提醒退化为噪声，真该拍板的 3 件被淹没）｜发现：2026-12-05（实机 + 数据侧核对）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本，Chromium 1600×857。

1. 左栏「等你拍板」分组共 8 行，但其中 5 行打开后没有任何可操作项：

   | 事项 | `status` | `deliverableState` | `pendingItems` | `pendingQuestion` |
   |---|---|---|---|---|
   | AI 公司收购 | pending_confirm | review | 0 | — |
   | 研发部门改造与工具投资 | pending_confirm | review | 0 | — |
   | 研发购置设备：预算核查与答复方案 | pending_confirm | review | 0 | — |
   | 运营团队大型活动策划 | pending_confirm | review | 0 | — |
   | 周末家庭 BBQ（30人）筹备（新流程生成） | pending_confirm | review | 0 | — |

   （真正有待决行的只有 BBQ Party 5 项、销售团队 4 项、芭比 14 项、AI公司收购谈判 4 项。）

2. 打开「AI 公司收购」→「进展与成果」：
   - 页头标签 `[data-testid=dsha-header-matter-tag]` 为 **`SPAN`「待你拍板」**（不可点、无 `role`）；
   - 页面内 `.dsha-pending-row` = 0、`.dsha-pending-block` = false；
   - 页面上没有任何「确认 / 接收 / 定稿 / 收下」按钮（`hasConfirmButton=false`）；唯一可终止事项的动作是页头「✓ 办完归档」；
   - 正文只写「仅展示本事项的幕僚进展与成果…」+ 协作记录（0）+ 一份交付物卡「00 结论摘要与默认假设（先读这一页）· 8 个文件」。

3. 同一个新建流程（`create1` 场景，真实跑模型）里，BBQ 事项完成后同样是 `pending_confirm` + 0 待决 + 交付物 `state=review`：左栏「等你拍板」，卡头「待你拍板 📎 2 份成果」，点进「进展与成果」同样没有任何待决行或确认按钮。也就是说这不是种子数据的陈旧状态，新交付也会稳定进入。

4. 用户视角：橙色「等你拍板」是客厅里唯一“必须处理”的信号。点进去找不到要拍什么，只能猜「是不是看完直接归档」；若归档，又没有「确认接收」的留痕；若不归档，事项永远占着橙色提醒。8 件里 5 件属于这种空提醒。

**证据文件**（scratch，不入库）：
- `runtime/tmp/scratch/r2/evidence/t31/01-empty-confirm.png`（AI 公司收购：待你拍板 + 0 行 + 无确认按钮）。
- `runtime/tmp/scratch/r2/evidence/t27/`、`t29/`（新生成 BBQ 事项同样形态）。
- 数据侧：`runtime/harness-home/cabinet/shared/matters.json`（上表逐项可核）。

## 根因（读码确认）

1. 状态推导：交付物 `deliverableState: 'review' | 'draft'` 经 `resolveDeliveredStatus` 映射为 `pending_confirm`，与「是否真的有待决项」无关；产生路径见 [`matter-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) 的 `resolveDeliveredStatus` / `reconcileActiveMatters` 分支。
2. 前端判定：`matterView()`（[`cards.ts`](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts)）把 `status === 'pending_confirm'` 直接当作 `awaiting`；`classifyMatterForBoard()`（[`action-board.ts`](../../packages/dsh-smart-assistant/src/client/action-board.ts)）据此把事项放进 `waiting` 桶并显示橙点，即使 `pendingItems.length === 0` 且 `pendingQuestion !== true`。
3. 操作面缺失：`renderMatterPendingBlock` 只在 `pendingItems.length > 0` 时渲染；原生 `userQuestions` 也只有存在问题时才投影。于是 `pending_confirm + 0 项` 这种状态在 UI 上既没有决策行，也没有「确认交付/定稿」动作，成为纯标签。

> 与 BUG-420 的关系：420 修的是「答完最后一项后 2 秒被轮询弹回 pending_confirm 且列表为空」。本条是同一症状的**非答题触发面**——从未有过待决项的 review 交付物长期占用「等你拍板」；420 的抑制条件 `pendingAnsweredAt !== undefined` 覆盖不到它。

## 复现

1. 用带种子数据的 home 起 dev 实例，看左栏「等你拍板」共 8 行。
2. 打开「AI 公司收购」（或「研发部门改造与工具投资」「运营团队大型活动策划」）→「进展与成果」。
3. 观察：页头「待你拍板」但待决行 0、无确认按钮；唯一动作是「✓ 办完归档」。
4. 数据侧确认该事项 `status=pending_confirm`、`deliverableState=review`、`pendingItems=[]`、`pendingQuestion` 未设。

## 修复方案（候选，未选定）

- 方案 A（最小）：`classifyMatterForBoard` / `matterView` 仅在 `pendingItems.length > 0 || pendingQuestion === true || 活 userQuestions` 时给 `awaiting`/橙点；`pending_confirm + 0 项` 归入「已交卷 · 可归档」，页头标签改「待你复核」。代价：改判据一处，最贴近「单点提醒降噪」契约；但需要同步 `docs/contracts/product.md` 的状态语义与测试快照。
- 方案 B：保留 `pending_confirm`，但补一个显式「确认收下 / 提交定稿」动作（写 `deliverableState: confirmed`），让「待你拍板」始终有可拍的板。代价：新增一条前端动作与宿主 API，语义更完整，但要设计确认后的状态迁移与撤销。
- 方案 C：让交付物流水线在产出 `state: review` 时必须同时给出至少一条待决项（或明确 `deliverableState: confirmed`），否则视为未完成。代价：改提示词与核验契约，可能误伤「无需拍板、直接可用」的交付。

## 修复方案（选定）

采用方案 A（单点提醒降噪，不新增确认 API）：

1. `matterView` 的 `awaiting` 只在真的有可拍板面时成立：`waiting_approval`、`pendingQuestion === true`、或 `pendingItems.length > 0`；裸 `pending_confirm + 0 项`不再置 `awaiting`、不再染橙色。
2. 裸 `pending_confirm` 的展示标签改为「待你复核 / Ready for review」，`classifyMatterForBoard` 因此把它归入「已交卷 · 可归档」，页头标签同步为非橙色。
3. `lobbyAwaitingTotals` 只统计 `awaiting`，橙色提醒件数降为真实可拍板事项数。
4. 同步更新 `docs/contracts/product.md` 与 `docs/contracts/data-model.md` 的状态语义：`pending_confirm` 表示「交付物自述待复核」，只有存在待决项/原生提问时才进入「等你拍板」提醒。

## 修好定义

1. 对 `status=pending_confirm`、`pendingItems=[]`、`pendingQuestion` 未设的事项：`matterView().awaiting === false`、`cls !== 'warn'`，左栏落入「已交卷」而非「等你拍板」，页头显示「待你复核」。
2. 对同一状态但 `pendingItems.length > 0` 或 `pendingQuestion === true` 的事项：`awaiting === true` 且保持橙色「待你拍板」。
3. `lobbyAwaitingTotals` 的 `matters` 不再计入空确认事项；有可拍板项的事项计数不变。
4. 回归测试覆盖「空确认不提醒 / 有项仍提醒」互补两态并先红后绿；相关 `docs/` 合同同 diff 更新。

## 验收证据

- `pnpm test:spec -- action-board-and-native-ux`：新增「空 pending_confirm 不进 awaiting、落 done 桶、标签为待你复核；有项/原生提问仍 warn」及 `lobbyAwaitingTotals` 互补断言。
- `docs/contracts/product.md` 与 `docs/contracts/data-model.md` 同 diff 更新，明确「仅在存在待决项或原生提问时进入等你拍板」。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
