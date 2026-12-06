---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-457：200% 缩放 / 矮视口（`720×450`）下首屏品牌标题 `私人幕僚台 / Executive Cabinet` 被顶部不可逆裁切

> 严重级别：P1（违反本仓 UI 6 刃验收中 200% 缩放 `720×450` 视口零裁切底线：主理人首屏存在待确认 Dock 条时，品牌图标与标题上半截永久被裁出滚动容器顶边之外，即使滚到 `scrollTop === 0` 仍无法看到完整标题）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome `720×450` 截图与几何实测）｜状态：修复就绪

## 现象与现场证据

- 在脏态实例（客厅存在 2 条待处理 AmbientDock 提示条 + 3 张开场白卡片）下将视口调至 `720×450` 实测并截图：
  - 滚动容器滚至 `scrollTop === 0`（`scrollerRect.top = 40`, `clientH = 410`, `scrollH = 427`）；
  - `[data-testid="dsha-hero-brand"]` 实测 `top = 23 < scrollerRect.top = 40`（`clippedAtTop: true`），截图中「私人幕僚台 / Executive Cabinet」标志与文字上半部分被顶部彻底截断。

## 根因（读码确认）

- `vendor/dsh/packages/client/ui-conversation/src/client/skeleton/HeroShell.module.css` 第 5–11 行为 `.root` 设置了 `display: flex; align-items: center; height: 100%;`（未带 `safe` 关键词）。
- 当首屏叠加 `.dsha-hero-wrap`（席位芯片 + 3 张开场卡）与 AmbientDock 告警条后总高度超过 `410px`，Flex `align-items: center` 会把内容向上溢出到负坐标（`scrollTop = 0` 以上），造成不可滚动恢复的顶部裁切。

## 复现

1. 启动脏态实例（或存在至少 1–2 条 AmbientDock 提示条），停留在空白主理人首屏。
2. 将浏览器视口缩至 `720×450`（或桌面 200% 缩放）。
3. 滚动到顶部（`scrollTop === 0`），观察品牌标题「私人幕僚台 / Executive Cabinet」上半截被顶边切掉。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 为含 `[data-testid="dsha-hero-brand"]` 的首屏 Flex 容器覆盖 `align-items: safe center;` 与安全上下内边距（不碰 `vendor/dsh`，零 `!important`，零 `[class*=]`），并在 `@media (max-height: 540px)` 下适度紧凑 `.dsha-hero-wrap` / `.dsha-hero-card` 间距。
- 同步在 [`probes/cdp/geometry-invariants.mjs`](../../probes/cdp/geometry-invariants.mjs) 增加首屏品牌顶边不可逆裁切检查（当 `[data-testid="dsha-hero-brand"]` 挂载时验证 `brandRect.top >= scrollerTop`），防止回归。

## 修好定义

1. 在 `720×450` 脏态首屏下滚至顶部时，`[data-testid="dsha-hero-brand"]` 完整可见（`top >= scrollerTop`，`clippedAtTop === false`），无任何上下裁切或水平溢出。
2. 桌面标准视口（`1440×900`、`1280×800`、`1024×768`）首屏仍保持居中美观，无视觉退化。
3. `pnpm walk:dirty` 五视口几何门禁与真实 Chrome `720×450` 截图复测全绿。
