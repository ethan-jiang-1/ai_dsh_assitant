---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-209：专项会话内无法查看或答复 README 派生待拍板项（`pendingItems` 在「对话」与「进展与成果」双失踪）

> 严重级别：P1（核心拍板闭环断链：左栏明确提示「N 项待定」，点进去却找不到这 N 项）｜发现：2026-12-04（exploratory CDP 测试）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `pnpm check` + `pnpm cdp:journeys` + `pnpm walk:dirty`｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测运行态 dev 实例（`runtime/harness-home`）左栏行动看板显示 `太太的 BBQ Party · 5 项待定`、`芭比主题派对策划 · 15 项待定`、`销售团队外出Party与预算申请 · 4 项待定`、`AI公司收购谈判打法 · 4 项待定`。
2. 点击进入 `太太的 BBQ Party`（`mtr-442e0730-5`，`/api/cabinet.state` 确认 `status: "pending_confirm"`, `pendingItems.length: 5`）：
   - 在默认「对话」页签中，DOM 探针返回 `hasDecisionCardInChat: false`、`dockVisible: null`，视觉截图确认整屏无任何待拍板卡片或这 5 项的入口；
   - 切换至「进展与成果」页签，顶部仅渲染 `太太的 BBQ Party` 摘要卡与 `本专事幕僚交接轨（2）`，同样**不渲染** `renderMatterPendingBlock`，5 项待定完全不可见。
3. 用户为了答复左栏提示的「5 项待定」，必须离开该专项、返回「私人主理人」并切到「进展与成果」页签才能在全局 `手头的事` 看板里找到这 5 项输入框。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/ambient-dock.ts`](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts) 在 DSH-Native 改版中移除了 `dsha-dock-matter` 提示条，将交互式提问委托给原生 `ui-user-questions`；
- 但 README / 交付物解析派生的 `matter.pendingItems` 并非原生 `ask_user_question` 交互事件，没有走 `ui-user-questions` 渲染；
- 同时 [`packages/dsh-smart-assistant/src/client/session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts) 第 99–125 行仅在 `isLobbyMain && activeMatters.length > 0` 分支下调用了 `renderMatterPendingBlock`，而在专项自身视图（`currentMatter !== undefined`）的 `dsha-view-matter-scope` 中从未调用 `renderMatterPendingBlock`，导致专项内两个页签均无 `pendingItems` 呈现面。

## 复现

1. 启动含 README 待定项的 dev 实例（`pnpm start`），确认左栏「等你拍板」下存在带 `N 项待定` 副标的专项（如 `太太的 BBQ Party · 5 项待定`）。
2. 点击该专项进入其独立会话。
3. 依次查看「对话」页签与「进展与成果」页签，均无法看到这 N 项待定条目或回复入口。

## 修好定义

1. 专项「进展与成果」页签顶部 `dsha-view-matter-scope` 卡片在 `pendingItems.length > 0` 时直接渲染 `renderMatterPendingBlock`，支持原地填写答复或按默认确认；
2. 专项顶栏 `dsha-header-matter-tag` 在存在 `pendingItems` 时为可点击按钮（或配合直达动作），点击切换至本专项的「进展与成果」页签；
3. 客户端单测同时覆盖专项内嵌渲染、交互提交通路与无 `pendingItems` 时的互补反例。

## 验收证据

- [session-views.ts](../../../packages/dsh-smart-assistant/src/client/session-views.ts) · [sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts)：专项「进展与成果」`dsha-view-matter-scope` 内嵌 `renderMatterPendingBlock`，顶栏 `dsha-header-matter-tag` 在存在待定项时直切「进展与成果」页签并滚动定位；
- [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：验证 `dsha-view-pending-*` 渲染与提交通路、无待定项互补反例以及顶栏徽章点击切页签。

## 修复方案（已选定）

- **方案 A（专项「进展与成果」内嵌 + 对话轻引导）**：在 [`session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts) 的 `currentMatter` 顶部卡片内直接渲染 `renderMatterPendingBlock`，并在专项「对话」页无原生 `userQuestions` 且 `pendingItems.length > 0` 时保留一条轻量单行引导跳到该待定区（或展开就地答复）。代价：需注意与原生 `ui-user-questions` 互斥，避免同时出现两块决策卡片。
- **方案 B（仅在专项「进展与成果」挂载 + 顶栏 `待你拍板` 徽章可点击跳转）**：把顶栏 `dsha-header-matter-tag` 在有 `pendingItems` 时升级为可点击按钮，点击直切本专项的「进展与成果」页并定位到 `renderMatterPendingBlock`。代价：多一次点击切换，但保持专项「对话」页与原生态输入框上方零额外条幅。
