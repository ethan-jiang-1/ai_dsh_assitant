---
status: 已修
severity: P1
opened: 2026-12-01
---

# BUG-111：事项卡与总览板缺少交付物直达入口、摘要被对话碎片覆盖且多面口径割裂（「跳窗探案」）

> 严重级别：P1（核心交互可用性级）｜发现：2026-12-01（4 单盯审 + 客户端源码核查）｜状态：已修（审查：agent — 四面临一致性与摘要保真复核 + 全量测试与门禁 ｜ 去向：none）

用户在客厅和「进展与成果」想确认「某件事到底产出了什么、核心建议是什么、文件在哪打开」，必须跨 3 层窗口（客厅卡 → 专事窗口 → 进展与成果 / 交付物总表 → 右栏阅读器）自行拼图；同时事项卡上的摘要经常被无关的对话碎片覆盖，同一事项在五个界面面上的状态词彼此打架。

## 现象与现场证据

1. **客厅事项卡与总览板点不开成果文件**：
   - 客厅事项卡上即使显示 `📎 1 份交付物`，也只是不可点击的静态标签；用户无法在客厅直接点开交付文件阅读。
   - 客厅「进展与成果」页签里的「活跃专事总览」每行只有「进入独立对话 → / 结案归档」，**连 `📎` 角标和交付文件列表都没有**，必须滚到页面最底部去「成果与正式文档」大池子里靠标题肉眼反推哪份文件属于哪个事项。
2. **事项卡摘要被闲聊/元解释覆盖，真正结论埋在子窗口**：
   - 现场 `runtime/harness-home/cabinet/shared/matters.json` 真实摘要实录：
     - `mtr-01c9eef4-d`（研发部门改造与工具投资）：`summary: "分两处看，我说明白："`
     - `mtr-7157888c-6`（AI 公司收购）：`summary: "不会。这个画面没有“推送通道”：我不切回本对话，就看不到此处的任何东西…"`
     - `mtr-442e0730-5`（太太的 BBQ Party）：`summary: "可以，而且不用搬——这个窗口本身就已经是这件事的独立专事了…"`
     - `mtr-b8fad59d-3`（销售团队外出Party）：`summary: "方案已出，财务与数据官（财务席）已按确定方式复算校验。"`（推荐档位 B 档 15,000 元完全没上卡）。
3. **同一事项多面口径不一致**：
   - 同一张派单完成时：客厅 `cabinet_ask` 卡标「✓ 已回流」，进展与成果交接轨标「已完成」，侧栏 hover 与事项卡却可能标「◉ 对话中」或「✓ 已交付」，各面各算各的。

## 根因（已确认，读码）

1. **交付物直达入口缺失或脆弱**：
   - [matter-cards.ts:73](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L73) 将 `📎 N 份交付物` 渲染为静态 `<span>`，未绑定 `openDeliverableInReader`，也不展示交付包内文件入口；
   - [session-views.ts:63-72](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L63-L72)「活跃专事总览」未关联 `m.deliverableDirs` 与 `state.deliverables`，未渲染任何交付物直达卡；
   - [matter-cards.ts:122, 134](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L122) 依赖 `ctx.sidebarRight?.mounted?.getSnapshot()`（右栏未挂载时直接隐藏阅读按钮）以及脆弱的 `dispatch.deliverableDir`（与 BUG-109 叠加导致按钮消失）。
2. **摘要提取策略把对话回复当成事项结论**：
   - [roster-bridge.ts:420-435](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L420-L435)（`matterSummaryCandidate`）在每次 `handleMatterTurnEnd` 时直接从最新回复散文切第一句；一旦用户在专事里追问系统用法或随口确认，原方案结论就被 `"分两处看，我说明白："` 这类句子覆盖，且从未从交付物摘要/README 提炼关键结论。
3. **状态映射散落多处，缺乏单一状态视图函数**：
   - [sidebar-slots.ts:63-71](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L63-L71)、[chrome/cards.ts:11-19](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L11-L19)、[matter-cards.ts:120-121](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L120-L121)、[session-views.ts:86-87](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L86-L87) 各自维护独立的状态文案与样式分支，未使用统一的事项/交付状态派生源。

## 复现

1. 在客厅开立 2 个专事并等待交付物落盘，然后在其中一个专事里追问一句「为什么这里没有提示？」；
2. 切回客厅，查看客厅事项跳转卡与「进展与成果 → 活跃专事总览」；
3. 实际：事项卡摘要已被追问回复的碎片覆盖；`📎 1 份交付物` 不可点击；总览板事项行无交付物直达入口，必须跳窗才能打开交付物。

## 修复方案（已选）

1. `chrome/cards.ts` 增单一派生 `matterView(matter, lang)`（状态词 / 交付进度 / 文件数 / 待拍板数），侧栏 hover、专事 Hero、客厅事项卡、总览板一律改消费它。
2. `matter-cards.ts` / `session-views.ts`：`📎` 改为可点击交付入口（复用 `renderDeliverableCard`，右栏未挂载也显示），总览板每行直接列出本事项交付文档；打开阅读器用事项会话 id，不再因 `sidebarRight` 未挂载而隐藏。
3. 摘要保真：`roster-bridge.matterSummaryCandidate` 优先取交付物 README 的首个结论句（`summarizeDeliverableConclusion`），元问答与半截冒号句不再覆盖既有摘要。
4. 测试：摘要门槛用例 + 客户端直达入口断言。

## 修好定义（判据，非计划）

- **直达成果**：客厅事项卡与「活跃专事总览」直接展示该事项关联的交付物入口（可一键在右栏 `SourceLinkedReader` 打开，不再强制先跳转专事窗口，也不因右栏尚未展开而隐藏按钮）。
- **结论保真**：事项摘要优先呈现交付物核心结论/推荐方案，不得被专事内的元问答、闲聊确认或半截冒号句（如 `"分两处看，我说明白："`）覆盖。
- **单一事实源**：侧栏 hover、专事 Hero、客厅事项卡、总览板统一消费同一事项状态派生逻辑，展示一致的状态词、交付进度（区分「已产出」与「可执行/待拍板」）与文件数量。

## 关联

- 关联兄弟卡：[BUG-109](BUG-109-matter-status-delivery-contract.md)（交付目录与契约状态）、[BUG-110](BUG-110-pending-decisions-invisible-in-lobby.md)（客厅待拍板聚合）。
- 来源研究：`runtime/tmp/ux-research/cabinet-ux-research.html`（根源 C/D、原则一/三）。

## 修复落地（证据）

- `chrome/cards.ts` 增 `matterView(matter, lang)`（状态词 / 交付进度 / 文件数 / 待拍板数 / 未读）作为单一派生源；`lobbyAwaitingTotals` 供客厅汇总。侧栏 hover、专事 Hero、客厅事项卡、活跃专事总览板统一消费它。
- 事项卡与总览板改用 `renderDeliverableCard` 直达交付包（点击即在右栏 `SourceLinkedReader` 打开，不再因右栏未挂载或 `dispatch.deliverableDir` 缺失而隐藏）；`📎 N 份` 保留为角标。
- 摘要保真：`roster-bridge.matterSummaryCandidate` 优先取交付物 README「结论/建议/推荐」小节首句（`summarizeDeliverableConclusion`），元问答与半截冒号句不再覆盖；无结论段时维持 BUG-103 门槛。
- 证据：`tests/core/bug-109-114-contracts.spec.ts`（结论优先于首行）；host 用例（交付结论成为事项摘要）；client 用例（总览板交付卡可点 + 待拍板标签）。
- 回归：BUG-103/098 摘要用例保持绿（无结论段时行为不变）。
