---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-229：`cabinet_open_matter` 同轮同时渲染 `tool.call.toolview` 与 `conversation.chat.turnTail` 两张重复专项卡片

> 严重级别：P1（每次主理人在客厅立项都会在同一条回复里叠出两张重复的专项卡片，直接干扰用户阅读与点击）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore3.mjs` 在客厅发送一轮触发 `cabinet_open_matter` 的对话）：
   - DOM 几何测量同时检出两张 `width > 0 && height > 0` 的可见专项卡片（指向同一专项 `mtr-483ad30d-c`）：
     - `dsha-matter-card-mtr-483ad30d-c`（来自 `tool.call.toolview`）：`{"x":485.3,"y":237,"width":737.4,"height":104}`；
     - `dsha-turn-matter-mtr-483ad30d-c`（来自 `conversation.chat.turnTail`）：`{"x":485.3,"y":277,"width":742.4,"height":104}`。
2. 在同一轮回复中，同一件新建专项既在工具调用视图呈现完整 `dsha-matter-card`，又在回复尾部 `dsha-turn-matter-cards` 再完整渲染一遍。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/matter-cards.ts`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L218-L223) 同时向 `conversation.chat.turnTail` 注册了 `createMatterTurnTail`（渲染 `TurnMatterCardItem`）并向 `tool.call.toolview`（`key: 'cabinet_open_matter'`）注册了 `createOpenMatterToolView`（渲染 `CabinetOpenMatterCard`）；
- 二者共用同一个 `renderMatterCard(...)`，而 DSH `ui-chat` 在工具组展开或行内渲染时同时显示 `tool.call.toolview` 与 `conversation.chat.turnTail`，未做去重或折收区分。

## 复现

1. 在「私人主理人」发起一次会调用 `cabinet_open_matter` 的对话（或回放包含 `cabinet_open_matter` 工具调用的记录）。
2. 等待该轮结束后检查对话区 DOM 或视觉界面：同一专项在工具行与回复底部各出现一张完整专项卡片。

## 修复方案（候选，未选定）

- **方案 A**：在 `tool.call.toolview`（`key: 'cabinet_open_matter'`）内仅渲染单行轻量工具摘要（或返回空/折叠提示），将完整可交互专项卡片唯一保留在 `conversation.chat.turnTail`（代价：需确认折叠工具流程区内部展开时提示清晰）。
- **方案 B**：仅保留 `tool.call.toolview` 并在原生工具折叠组收起时靠 `turnTail` 呈现（通过样式/状态互斥确保二者不同时显示两张完整卡片）（代价：依赖 `ui-chat` 工具折叠组 DOM 状态）。

## 修好定义

- `tool.call.toolview`（`cabinet_open_matter`）仅渲染单行轻量工具摘要条（`dsha-matter-tool-row`），完整可交互专项卡（含交付物、原生芯片与待拍板区）唯一保留在 `conversation.chat.turnTail`（`dsha-turn-matter-*`）。
- 回归测试证明：同轮仅出现 1 张完整 `.dsha-matter-card`（位于 `turnTail`），工具行仅为轻量摘要行。

## 验收证据

- [matter-cards.ts](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts)、[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)、[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 与 [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)：`tool.call.toolview` 精简为单行 `.dsha-matter-tool-row`，完整交互卡唯一存于 `conversation.chat.turnTail`。
