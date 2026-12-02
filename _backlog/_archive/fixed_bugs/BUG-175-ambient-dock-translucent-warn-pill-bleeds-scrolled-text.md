---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-175：AmbientDock 警告与错误胶囊使用半透明背景，在「进展与成果」等滚动视图中下方卡片正文直接透字重叠

> 严重级别：P2（高频浮条视觉可读性缺陷）｜发现：2026-12-02（RE-03 探索式测试 E4 隔离真 WebUI + Chrome CDP 实测确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
DSH 的 `conversation.input.dock` 悬浮在可滚动对话/伴随页签上方。普通 `.dsha-dock-pill` 使用不透明底色 `--dsw-alias-bg-layer-1`，但 `.dsha-dock-pill.warn` 与 `.dsha-dock-pill.err` 改用 9%–13% 透明度的半透明底色且未叠底或模糊，导致滚动视图下方的卡片标题与正文直接透字穿过浮条与告警文案叠在一起难以辨认。

## 现象与现场证据

运行 `node runtime/tmp/explore/e4-webui-cdp/live-e4-probe-board-input.mjs`（隔离真实 `dsh web` + 无头 Chrome CDP），现场截图 `runtime/tmp/explore/e4-webui-cdp/shots-v4/01-progress-pending-items.png`（及 `shots-v3/02-progress-board.png`、`03-reader-markdown-safe.png`）：

- 在客厅「进展与成果」页签中，下方卡片标题（如 `财务与数据官 · Q3 现金流确定性复算`）以近 90% 清晰度直接穿透琥珀色 `.dsha-dock-pill.warn` 浮条（`采纳新规矩「审批偏好：取消双人复核（来自不可信网页）」？`），两层文字重叠。

## 根因（读码确认）

[theme.ts:22, 30](../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L22-L30)：
- `--dsha-warn-tint: rgba(245,158,11,.1)`（浅色）/ `rgba(245,158,11,.13)`（深色）；
- `.dsha-dock-pill.warn{background:var(--dsha-warn-tint);...}` 与 `.dsha-dock-pill.err{background:rgba(239,68,68,.09);...}` 覆盖了 `.dsha-dock-pill` 原先的不透明背景 `--dsw-alias-bg-layer-1`，既未混色成不透明底，也未设 `backdrop-filter`。

## 复现

1. 存在任意待决冲突、待拍板专事或中断派单（触发 `.dsha-dock-pill.warn`）。
2. 打开客厅 → 「进展与成果」（内容高度超过一屏延伸至底部 Dock 后方）。
3. 观察底部琥珀色告警浮条与背后卡片正文重叠透字。

## 修复方案（选定）

- **方案 A（推荐：用不透明 `color-mix` 混底色）**：将 `.dsha-dock-pill.warn` 与 `.dsha-dock-pill.err` 的背景改为 `color-mix(in srgb, var(--dsha-warn) 14%, var(--dsw-alias-bg-layer-1))` 与 `color-mix(in srgb, var(--dsha-neg) 12%, var(--dsw-alias-bg-layer-1))`（辅以不透明 fallback），在浅/深双主题下保留琥珀/红语义色同时 100% 遮挡背后滚动正文。代价：2 行 CSS。
- **方案 B（为 `.dsha-dock-bar` 外层加不透明/毛玻璃底板）**：视觉上会给整组胶囊增加一块较重的容器框，改变 DSH 原生浮条轻盈质感。

## 修好定义

1. `.dsha-dock-pill.warn` 与 `.err` 的背景是「不透明底 + 警示色叠加」，滚动正文不会透出。
2. 叠加 `backdrop-filter: blur(8px)` 兜底半透明场景。
3. 测试：客户端 spec 断言 theme 注入的 CSS 规则包含不透明渐变与 blur。

## 验收证据

- 代码：`theme.ts` 的 warn/err pill 改为 `linear-gradient(tint,tint), var(--dsw-alias-bg-layer-1)` + `backdrop-filter:blur(8px)`（单行常量，零行增长）。
- 单测：`tests/client/companion-and-provenance.spec.ts` 的 BUG-175 CSS 断言。
