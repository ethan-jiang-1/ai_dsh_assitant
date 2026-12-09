---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-457：200% 缩放 / 矮视口（`720×450`）下首屏品牌标题 `私人幕僚台 / Executive Cabinet` 被顶部不可逆裁切

> 严重级别：P1（违反本仓 UI 6 刃验收中 200% 缩放 `720×450` 视口零裁切底线：主理人首屏存在待确认 Dock 条时，品牌图标与标题上半截永久被裁出滚动容器顶边之外，即使滚到 `scrollTop === 0` 仍无法看到完整标题）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome `720×450` 截图与几何实测）｜状态：已修 ｜ 审查：agent — 根因实证修正、geometry-invariants 负例测试、真实 Chrome `720×450` 截图复测、`pnpm check` 与 `pnpm check:ui` 全绿 ｜ 去向：none

## 现象与现场证据

- 在脏态实例（客厅存在 2 条待处理 AmbientDock 提示条 + 3 张开场白卡片）下将视口调至 `720×450` 实测并截图：
  - 滚动容器滚至 `scrollTop === 0`（`scrollerRect.top = 40`, `clientH = 410`, `scrollH = 427`）；
  - `[data-testid="dsha-hero-brand"]` 实测 `top = 23 < scrollerRect.top = 40`（`clippedAtTop: true`），截图中「私人幕僚台 / Executive Cabinet」标志与文字上半部分被顶部彻底截断。

## 根因（读码确认）

- 初判假设（已由复测细化）：原怀疑 `vendor/dsh/packages/client/ui-conversation/src/client/skeleton/HeroShell.module.css` 第 5–11 行的 `align-items: center`，实机加规则后 `brandTop` 仍为 `28 < 40`。
- 实证确认根因：读 `vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationContent.tsx` 与 `ConversationRoot.module.css` 第 636–640 行确认，真正把整个 `[data-composer-seat]`（含 `HeroShell` + `.dsha-hero-wrap` + `AmbientDock` + `InputBar`）垂直居中并向负坐标推挤的是滚动容器自身规则：`.root[data-phase='hero'] .scrollBody, .embeddedBody[data-content-phase='hero'] .scrollBody { justify-content: center; overflow-y: auto; }`（特异性 `(0, 3, 0)`，缺少 `safe` 关键词）。
- 当首屏叠加 `.dsha-hero-wrap` 与 AmbientDock 告警条后总高度超过 `410px`，Flex 列容器的 `justify-content: center` 会将顶部推入 `scrollTop = 0` 以上的不可滚动区域。

## 复现

1. 启动脏态实例（或存在至少 1–2 条 AmbientDock 提示条），停留在空白主理人首屏。
2. 将浏览器视口缩至 `720×450`（或桌面 200% 缩放）。
3. 滚动到顶部（`scrollTop === 0`），观察品牌标题「私人幕僚台 / Executive Cabinet」上半截被顶边切掉。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 使用特异性 `(0, 4, 0)` 的公开属性选择器 `[data-conversation-content][data-content-phase="hero"] [data-conversation-scroll]:has([data-testid="dsha-hero-brand"])` 覆盖 `justify-content: safe center; padding-block: 12px; box-sizing: border-box;`（不碰 `vendor/dsh`，零 `!important`，零 `[class*=]`），并在 `@media (max-height: 540px)` 下适度紧凑 `.dsha-hero-wrap` / `.dsha-hero-card` 间距。
- 同步在 [`probes/cdp/geometry-invariants.mjs`](../../../probes/cdp/geometry-invariants.mjs) 增加首屏品牌顶边不可逆裁切检查（`heroBrandTopClip`），防止回归。

## 修好定义

1. 在 `720×450` 脏态首屏下滚至顶部时，`[data-testid="dsha-hero-brand"]` 完整可见（`top >= scrollerTop`，`clippedAtTop === false`），无任何上下裁切或水平溢出。
2. 桌面标准视口（`1440×900`、`1280×800`、`1024×768`）首屏仍保持居中美观，无视觉退化。
3. `pnpm walk:dirty` 五视口几何门禁与真实 Chrome `720×450` 截图复测全绿。

## 验收证据

- [`tests/checks/geometry-invariants.test.mjs`](../../../tests/checks/geometry-invariants.test.mjs) 新增 `BUG-457` `heroBrandTopClip` 负例与正例测试（7/7 通过）。
- [`tests/client/companion-and-provenance.spec.ts`](../../../tests/client/companion-and-provenance.spec.ts) 校验 `[data-conversation-content][data-content-phase="hero"] [data-conversation-scroll]:has([data-testid="dsha-hero-brand"])` 与 `justify-content:safe center`（通过）。
- 实机 Chrome `720×450` 脏态双 Dock 告警复测与截图目检：`brandTop: 52 >= scrollerTop: 40`（`clippedAtTop: false`），品牌图标与标题完整可见。
- `pnpm check`（516/516 单测、17/17 门禁零警告）与 `pnpm check:ui`（含 5 视口 `walk:dirty` `720×450` 零违规）全绿。
