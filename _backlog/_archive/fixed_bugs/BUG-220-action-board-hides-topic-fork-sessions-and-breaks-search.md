---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-220：左栏行动看板替换 `WorkspaceBrowser` 后，`分支会话`/分话题成无入口孤岛且 `Alt+Cmd+K` 搜索失效

> 严重级别：P1（用户点选原生「分支会话」或存在 `primaryTopicSessionIds` 后，只要切回主页就再也找不到该会话；全局搜索快捷键完全静默失效）｜发现：2026-12-04（exploratory CDP 实测）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`runtime/tmp/cdp/explore-ux-out/`）：
   - 在主页「私人主理人」发出 2 轮对话后，点击回复下方原生「分支会话」（Fork）按钮，页面切入分支出的新会话；
   - `GET /api/cabinet.state` 返回：`beforeTopics: 0 -> afterTopics: 1`（`primaryTopicSessionIds` 成功记录该会话）；
   - 点击左栏「私人主理人」返回主页，左栏行动看板（`dsha-action-board`）仅显示「手头的事」9 项专项（`boardCount: 9`），**既不列出该分支/分话题会话，界面上也无任何其他会话入口**，一旦切走即彻底失联。
2. 在页面内触发原生 `session.search` 快捷键（`Alt+Meta+K`），实测 DOM 探针返回 `{"hasSearchInput":false,"activeEl":"DIV"}`，没有任何搜索框或会话列表弹出。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts#L76-L168) 以 `priority: -10` 占用了 `sidebar.workspaces` 单槽，完全取代了原生 `WorkspaceBrowser`；
- 新看板只渲染 `primary.currentSessionId` 锚点与 `state.matters`（4 桶），既未消费 `state.primaryTopicSessionIds`，也未对 `sessionsById` 中不属于席位/专项的会话提供入口；
- 原生 `ui-workspace` 的 `session.search`（`Alt+Cmd+K`）依赖 `WorkspaceBrowser` 挂载监听 `shortcutState.searchRequest`（见 [`WorkspaceBrowser.tsx`](../../../vendor/dsh/packages/client/ui-workspace/src/client/rows/WorkspaceBrowser.tsx#L1121-L1128)），看板替换后该订阅随之消失。

## 复现

1. 启动 Web 实例并在「私人主理人」发送一轮对话。
2. 点击助理回复工具条的「分支会话」按钮（或按 `Alt+Cmd+F`），确认进入分支新会话（`/api/cabinet.state` 的 `primaryTopicSessionIds` 增加 1 条）。
3. 点击左栏顶部「私人主理人」回到主场，观察左栏与全界面——刚分支出的会话无任何入口可切回；按 `Alt+Cmd+K` 亦无搜索反应。

## 修复方案（候选，未选定）

- **方案 A**：在行动看板「手头的事」下方（或折叠分组）补列 `primaryTopicSessionIds` 对应会话（读取 `sessionsById[sid]?.displayTitle`），并接管或挂载轻量搜索筛选框响应 `session.search`（代价：增加左栏信息密度与约 30 LOC 客户端代码）。
- **方案 B**：禁用/隐藏与分话题入口不兼容的 `session.fork` / `session.search` 表面，或把分支操作直接引导为新建专项（`cabinet_open_matter`）（代价：削弱原生会话分支能力，但保持极薄行动看板纯度）。

## 修好定义

- 左栏行动看板渲染 `primaryTopicSessionIds` 对应分话题/分支会话（取 `sessionsById[sid]` 标题并支持点击直切），并在顶部「手头的事」旁提供轻搜索框筛选专项与分话题。
- `Alt+Cmd+K`（桌面端 `Cmd+K`）捕获唤起（必要时先展开窄轨）并聚焦 `[data-testid="dsha-board-search"]`（弹窗打开期间放行）。
- 回归测试证明：`primaryTopicSessionIds` 在左栏可见可点，且 `Alt+Cmd+K` 打开并聚焦搜索框按关键词过滤。

## 验收证据

- [action-board.ts](../../../packages/dsh-smart-assistant/src/client/action-board.ts)、[brand-and-home.ts](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 与 [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：左栏接回 `primaryTopicSessionIds`「分话题」组与 `dsha-board-search` 搜索过滤，`KeyK` 转派 `dsha:board-search` 并在收起态先展开侧栏后聚焦。
