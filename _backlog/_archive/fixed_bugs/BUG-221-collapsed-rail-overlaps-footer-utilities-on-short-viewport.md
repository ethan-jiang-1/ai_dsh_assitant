---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-221：左栏收起窄轨 `.dsha-board-rail` 缺少滚动约束，矮视口下 `+N` 溢出钮与底部「记忆 / 规矩」按钮物理重叠

> 严重级别：P1（笔记本或半屏矮视口收起左栏时，顶部事项点与 `+N` 按钮直接盖在底部导航按钮上导致误触与视觉遮挡）｜发现：2026-12-04（exploratory CDP 实测 `1024×560` 视口）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 准备含 ≥8 个非归档专项的环境（触发窄轨 6 个点 + `+3` 溢出按钮 `dsha-rail-overflow`），在 `1024×560` 视口下点击收起左栏。
2. 实测 CDP `getBoundingClientRect()` 几何结果：
   - `.dsha-board-rail`：`top: 114, bottom: 452, height: 338`；
   - `dsha-rail-overflow`（`+3` 按钮）：`top: 412, bottom: 448`；
   - `dsha-footer-utils`（底部「记忆 / 规矩 / 幕僚」区）：`top: 376, bottom: 500`；
   - 实测 `railOverlapsFooter: true`——`.dsha-board-rail` 向下溢入底部区 `76px`，`+3` 按钮直接压在「记忆」（`376..412`）与「规矩」（`416..452`）按钮之上。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/chrome/theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L32) 中 `.dsha-board` 设置了 `height:100%; min-height:0;` 且子容器 `.dsha-board-scroll` 设置了 `flex:1; min-height:0; overflow-y:auto;`；
- 但窄轨分支 `.dsha-board-rail`（[`action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts#L116)）仅定义了 `display:flex; flex-direction:column; align-items:center; gap:6px; padding:4px 0;`——既没有 `height:100% / max-height:100%` 与 `min-height:0`，也没有 `overflow-y:auto`，导致 8 个 `36×36` 按钮总高 `338px` 撑出父容器 `.regionArea` 并盖住 `.footArea`。

## 复现

1. 在工作台创建或保留 ≥7 个非归档专项。
2. 将浏览器窗口高度调整为 `560px`（如 `1024×560` 半屏或小屏笔记本）。
3. 点击左栏左上角收起侧栏进入窄轨模式，观察左侧轨道中下部 `+N` 按钮与底部「记忆 / 规矩」图标位置。

## 修复方案（候选，未选定）

- **方案 A**：为 `.dsha-board-rail` 补齐 `max-height: 100%; min-height: 0; overflow-y: auto; scrollbar-width: none;`（或随高度动态减少展示圆点数），防止撑破 `.regionArea` 侵入底部栏（代价：极矮窗口下尾部圆点需滚动或提前折叠成 `+N`）。
- **方案 B**：在 `SidebarRoot` `.regionArea` 侧的窄轨容器内配合动态可视点数上限（依据容器高度或固定上限 4–5 个）并叠加 `overflow-y: auto` 兜底（代价：需少量客户端逻辑测算或固定保守上限）。

## 修好定义

- `.dsha-board-rail` 补齐 `height:100%;max-height:100%;min-height:0;overflow-y:auto;scrollbar-width:none;box-sizing:border-box;`，且 `.dsha-rail-btn` 设为 `flex-shrink:0`。
- 样式单测与 `1024×560` 实机/探针验证 `.dsha-board-rail` 不再向下溢出覆盖 `.dsha-footer-utils`。

## 验收证据

- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 与 [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：`.dsha-board-rail` 补全 `height:100%;max-height:100%;min-height:0;overflow-y:auto;box-sizing:border-box;` 与 `.dsha-rail-btn{flex-shrink:0;}`，消除矮视口重叠。
