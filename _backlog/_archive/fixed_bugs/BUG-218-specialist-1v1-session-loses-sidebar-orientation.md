---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-218：进入后台幕僚 1v1 直连会话后左栏所有导航项均失焦，用户失去空间定位

> 严重级别：P2（进入 1v1 专席对话后左栏零高亮，无法从侧栏判断当前位置）｜发现：2026-12-04（exploratory CDP 测试）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `pnpm check` + 实机 Chrome 1v1 直连点击核验｜去向：none
> 可关闭：是

## 现象与现场证据

1. 在隔离克隆实例中点击左栏底部「幕僚」打开「我的幕僚」面板，再点击 `机要秘书` 的 `1v1 直连` 按钮（`dsha-seat-open-secretary`，`11-specialist-1v1.png`）：
   - 主区打开了 `机要秘书` 的 1v1 独立会话；
   - 此时观察整个左侧边栏：`私人主理人` 未选中、`手头的事` 无任何项选中、底部 `记忆 / 规矩 / 幕僚` 三个按钮也全部未选中；
   - `document.documentElement.dataset.dshaSurface` 为 `null`（因为该空白会话尚未挂载 `conversation.session.header.utilities`）。
2. 当用户切去其他页面后，若想回到刚才的 1v1 对话，只能重新点底部「幕僚」→ 找到该专席 → 再点 `1v1 直连`。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 第 88 行与第 176 行：
  - `isHomeActive` 仅在 `mainSid === primary.currentSessionId` 时为真；
  - 看板条目仅匹配 `state.matters`；
  - 底部 `幕僚` 按钮仅在 `activePanelId === CABINET_PANEL_ID` 时高亮，进入后台专席会话后 `activePanelId` 变为 `null`，因此左栏所有区域全部无激活态。

## 复现

1. 点击左栏底部「幕僚」打开「我的幕僚」面板。
2. 点击任意后台专席（如 `机要秘书` 或 `财务与数据官`）卡片上的 `1v1 直连`。
3. 观察整个左侧边栏：无任何导航项或工具按钮处于选中高亮态。

## 修好定义

1. 在 `action-board.ts` 的 `CabinetFooterUtilities` 中检测当前主视图会话是否命中非主入口后台幕僚席位（`findSeatBySession`），若是则在 `activePanelId === null` 时给「幕僚」按钮加上激活指示态（如 `.active` 或 `.in-seat` + 清晰高亮），且同步置 `data-dsha-surface="specialist"` 或保持清晰定位；
2. 切回主场或任意专项时该高亮立即取消（互补反例）；
3. 补齐客户端单测验证 1v1 会话高亮与切回灭灯。

## 验收证据

- [action-board.ts](../../../packages/dsh-smart-assistant/src/client/action-board.ts) · [sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts)：`CabinetFooterUtilities` 订阅 `sidebarRight.mounted` 与 `layout.panelInfo`，命中非主入口专席会话时激活 `dsha-footer-team` 并在 `createHeroSeatChip` 同步 `data-dsha-surface="specialist"`；
- [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)（含切回主场灭灯互补反例）+ 实机 Chrome 1v1 点击验证 `teamActive: true, surface: "specialist"`。

## 修复方案（已选定）

- **方案 A（处于后台专席 1v1 会话时高亮底部「幕僚」入口）**：在 [`action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 的 `CabinetFooterUtilities` 中检测当前 `mainSid` 是否属于非主入口幕僚席位（`findSeatBySession`），若是则在 `activePanelId === null` 时给「幕僚」按钮赋予激活态（或轻态指示点），提供清晰的空间归属。代价：需要给 `CabinetFooterUtilities` 透传 `useSessions` 或读 `mounted` 会话 ID。
- **方案 B（在左栏底部或「手头的事」下方渲染当前打开的临时 1v1 专席指示行）**：当用户主动打开某个后台专席 1v1 会话时，在左栏临时展示一行带退出按钮的「正在 1v1：机要秘书」定位条。代价：增加左栏动态元素，需控制高度与克制原则。
