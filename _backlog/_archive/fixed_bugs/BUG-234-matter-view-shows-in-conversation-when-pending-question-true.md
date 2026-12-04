---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-234：`matterView` 在专项 `pendingQuestion === true` 时仍返回「对话中」蓝标，左栏与顶栏/看板状态撕裂

> 严重级别：P1（专项内触发 `ask_user_question` 等待用户回答时，左栏归入「等你拍板」，但专项顶栏、Hero 与主页「进展与成果」看板却显示蓝色「对话中」且不可点击）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore4.mjs`，将专项 `mat-dirty-q4` 设为 `status: 'turned', pendingQuestion: true, pendingItems: []`）：
   - 左栏行动看板分桶：`leftGroup: "dsha-board-group-waiting"`，`leftText: "Q4 预算与定价方案等你拍板"`；
   - 主页「进展与成果」总看板同张专项卡片徽章：`progressTag: "对话中"`（非警示态）。
2. 核对 [`packages/dsh-smart-assistant/src/client/chrome/cards.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L42-L48) 的 `matterView`：
   ```ts
   const awaiting = matter.status === 'waiting_approval' || matter.status === 'pending_confirm' || matter.pendingQuestion === true || pendingItems.length > 0
   ...
   const label = pendingItems.length > 0 && (matter.status === 'delivered' || matter.status === 'turned') ? tr(`待你拍板 ${String(pendingItems.length)} 项`, `${String(pendingItems.length)} awaiting you`, lang) : base.txt
   return { status: matter.status, label, cls: pendingItems.length > 0 && base.cls !== 'warn' ? 'warn' : base.cls, ... }
   ```
   - `awaiting` 正确判断了 `matter.pendingQuestion === true`，所以左栏 [`action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts#L56-L59) 把它分入「等你拍板」；
   - 但 `matterView` 的 `label` 与 `cls` **只检查了 `pendingItems.length > 0`，完全忽略了 `matter.pendingQuestion === true`**，导致返回 `'对话中'` 与 `cls: 'run'`；所有消费 `matterView` 的表面（专项顶栏 `dsha-header-matter-tag`、专项 Hero `dsha-hero-matter-status`、客厅 `TurnMatterCard`、总看板卡片）全部把「待你回答」错写成「对话中」。

## 根因（读码确认）

- `matterView` 的 `awaiting` 分支与 `label` / `cls` 分支条件不对称，`pendingQuestion === true && pendingItems.length === 0` 时未覆盖 `base.txt` 和 `base.cls`。

## 复现

1. 在任意 `turned` 状态的专项触发原生 `ask_user_question`（`pendingQuestion: true` 且无 README 派生 `pendingItems`）。
2. 对比左栏行动看板与专项顶栏 / 客厅卡片 / 进展看板：左栏显示在「等你拍板」，其余三处均显示蓝色「对话中」。

## 修复方案（候选，未选定）

- **方案 A**：在 `matterView` 中当 `pendingItems.length === 0 && matter.pendingQuestion === true && (matter.status === 'turned' || matter.status === 'delivered')` 时，将 `label` 设为 `tr('待你回答', 'Awaiting answer', lang)` 且 `cls` 设为 `'warn'`（代价：仅 ~2 LOC，全表面语义立即对齐）。
- **方案 B**：由宿主 [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L882) 在 `markMatterPendingQuestion` 时直接置为 `waiting_approval` 或 `pending_confirm` 并在回答后恢复（代价：可能与交付状态机交织，不如视图层统一派生清晰）。

## 修好定义

- `matterView` 在 `pendingQuestion === true && pendingItems.length === 0` 且基础态非 `warn` 时输出 `'待你回答'` / `'Awaiting answer'` 与 `cls: 'warn'`；`createHeroSeatChip` 点状态同步优先 `mv.awaiting`。
- 回归测试证明：专项顶栏、Hero 与进展看板对 `pendingQuestion: true` 均呈 `warn`「待你回答」。

## 验收证据

- [cards.ts](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts)、[sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 与 [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：`matterView` 识别 `pendingQuestion && pendingItems.length === 0` 输出「待你回答 / warn」，Hero 圆点优先响应 `mv.awaiting`。
