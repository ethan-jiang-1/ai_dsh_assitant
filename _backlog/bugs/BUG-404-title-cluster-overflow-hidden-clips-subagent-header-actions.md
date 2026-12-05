---
status: 排查中
severity: P1
opened: 2026-12-05
---

# BUG-404：事项顶栏 `[class*="titleCluster"]:has(.dsha-matter-back) { overflow: hidden }` 在窄屏或展开右栏时静默裁切原生子代理透视按钮

> 严重级别：P1（直接破坏 P2 核心契约「页头 `ui-subagent` 一键右栏分栏透视」，窄屏或打开右栏时按钮被静默裁出视口且无溢出提示）｜发现：2026-12-05（读码交叉核对 `vendor/dsh` 确认）｜状态：排查中

## 现象与现场证据
- 进入一个已派生幕僚子代理的事项（页头 `.headerActions` 渲染 `← 私人主理人`、`综合协调档`、`N 个子智能体` 及作业按钮）。
- 在 1024px–1280px 窗口同时展开右侧边栏（例如打开「溯源阅读」或工作区文件），或收起左侧边栏（使 `.headerUtilities` 追加显示待拍板胶囊）时，中央列收敛至 `400–520px`。
- 此时 `.headerUtilities` 与 `.headerCorner` 占去约 196–278px，`.titleCluster` 仅剩约 124–216px（macOS 折叠侧栏下因 `--dsh-frame-leading-clearance` 仅剩更窄）；由于 `.crumbs` 仍强制 `min-width: 44–64px` 且 `.titleCluster` 设了 `overflow: hidden`，右侧的原生 `SubagentCatalogAction`（`N 个子智能体`）与 `JobListAction` 被无声裁切截断、完全不可点击。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 2311–2330 行与第 2380–2385 行给原生 `.titleCluster` 强加了 `overflow: hidden`，同时给 `.crumbs` 设了 `min-width: 64px`（`@container (max-width: 520px)` 仍保留 `min-width: 44px`）、给 `.crumbCurrent` 设了 `min-width: 56px / 36px`。
- 而原生 `vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationRoot.module.css` 中 `.titleCluster` 原先刻意不设 `overflow: hidden`、`.crumbs` 允许 `min-width: 0` 以把宽度让给 `flex: none` 的 `.headerActions` 交互按钮。覆盖后标题面包屑与硬裁切反客为主，把交互按钮挤出裁切边界。

## 复现
1. 打开一个带有子代理的事项（如实机中的「太太的 BBQ Party」，页头显示 `1 个子智能体`）。
2. 将浏览器窗口调至 1024px–1280px 并打开右侧边栏（点击右上角「打开右侧边栏」或打开一份交付物进入「溯源阅读」），使主对话栏宽缩至 ≤ 520px。
3. 观察事项顶栏：`1 个子智能体` 按钮被 `.titleCluster` 的 `overflow: hidden` 向右裁切或彻底消失，无法点击透视子代理。

## 修复方案（候选，未选定）
- 方案 A（移除 `.titleCluster` 的 `overflow: hidden` 并恢复 `.crumbs` `min-width: 0`，优先保交互按钮）：仅在 `.crumbs` 上做文字截断，移除 `.crumbs`/`.crumbCurrent` 的刚性 `min-width` 下限，并在 `@container (max-width: 480px)` 下将纯展示性的 `.dsha-header-matter-tag` 压缩为圆点/短态，保证 `← 返回`、`N 个子智能体` 与 `✓ 办完归档` 永不被裁切。代价：极窄宽下标题截断更短（标题在左栏与正文已可见），但零交互控件丢失。
- 方案 B（容器 `< 520px` 时收拢事项操作至紧凑菜单）：在极窄宽度下把非高频状态/归档操作收进顶栏操作菜单，为原生子代理与返回按钮留出固定空间。代价：交互层级多一次点击，组件适配略复杂。
