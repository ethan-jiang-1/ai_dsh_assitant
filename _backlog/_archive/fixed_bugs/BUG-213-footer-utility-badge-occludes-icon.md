---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-213：左栏底部工具栏角标（`.dsha-nav-badge`）直接压住并遮挡「记忆」「规矩」图标本体

> 严重级别：P2（常驻导航首屏视觉瑕疵，深浅双色模式均复现）｜发现：2026-12-04（exploratory CDP 测试）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `pnpm check` + `pnpm cdp:journeys`（J4）+ 实机 Chrome 边界几何检测｜去向：none
> 可关闭：是

## 现象与现场证据

1. 在深色模式（`live-01-initial.png`、`live-panel-routines.png`、`seed-01-lobby-dark.png`）与真实浅色模式（`01-light-lobby.png`、`04-light-team.png`）下，左栏底部「记忆」的橙色角标（如 `2`）与「规矩」的蓝色角标（如 `1`）均严重覆盖其下方 15×15 图标的上半部分，肉眼几乎无法辨认原图标形状。
2. DOM 几何测量结果（`live-deep-inspect.badgeChecks`）：
   - `dsha-footer-routines` SVG 图标边界：`{ x: 132, y: 670, w: 15, h: 15 }`；
   - 同按钮内 `.dsha-nav-badge` 边界：`{ x: 135, y: 666, w: 18, h: 12 }`；
   - 两者水平重叠 `12px`（占图标宽度 80%）、垂直重叠 `8px`（占图标高度 53%），判定 `overlaps: true`。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 第 180 行使用 `navBadgeIcon`（[`chrome/cards.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) 第 145–146 行）把 `15×15` SVG 包在贴身 `position: relative; display: inline-flex` 容器内；
- [`packages/dsh-smart-assistant/src/client/chrome/theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 第 26 行定义 `.dsha-nav-badge { position: absolute; top: -4px; right: -6px; min-width: 12px; height: 12px; padding: 0 3px; }`；由于含 padding 后实际渲染宽度达 `18px`，`right: -6px` 会向左回伸 `12px` 直接盖满 `15px` 图标顶部。

## 复现

1. 启动 dev 实例（默认至少启用 1 条常规流程，因此「规矩」常驻蓝色角标 `1`；有待裁决记忆冲突/提案时「记忆」出现橙色角标）。
2. 观察左栏底部 `记忆 / 规矩 / 幕僚` 三个工具按钮（深色与浅色模式均可观察）。
3. 可见蓝色 `1` / 橙色 `2` 徽标直接盖在时钟与书本图标上半部分。

## 修好定义

1. `.dsha-nav-badge` 定位改锚在图标外右上角（展开态与窄栏 `rail` 态均不裁切且与 15×15 SVG 图标区域重叠像素为 0）；
2. 保留 `dsha-nav-memory-badge`、`dsha-nav-routines-badge` 与 `dsha-nav-conflict-badge` 语义与数字展示，确保 `pnpm cdp:journeys` J4 绿灯；
3. 客户端单测与实机 CDP 几何检测均确认角标与图标无交叠。

## 验收证据

- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts)：将 `.dsha-nav-badge` 锚至 `top:-5px;left:100%`（`.rail` 下微调为 `left:calc(100% - 2px);top:-4px`）；
- [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) + `pnpm cdp:journeys`（J4）+ 实机 Chrome 几何测量：`dsha-footer-memory` / `dsha-footer-routines` 均 `ox: 0, overlaps: false`。

## 修复方案（已选定）

- **方案 A（扩大相对锚点偏移或改定位到按钮右上角）**：给 `.dsha-footer-btn` 加 `position: relative`，展开态把 `.dsha-nav-badge` 锚在按钮右上角（如 `top: 4px; right: 12px`）或把 `navBadgeIcon` 偏移调为 `top: -5px; right: -10px` 并缩小圆点/单数 pill 宽度，确保与 15px 图标主体零遮挡（同时在窄栏 `rail` 态单独校准）。代价：需同步检查窄栏 `36×36` 按钮内角标不裁切。
- **方案 B（仅在待处理告警时显示小圆点，去掉常规计数数字）**：参考「克制提醒」原则，「规矩」已启用条数属于静默信息，不挂常驻数字角标；仅「记忆」待处理冲突/提案显示紧凑角标并外移偏移量。代价：需核对现有 CDP J4（`dsha-nav-routines-badge`）断言是否仍要求展示启用数。
