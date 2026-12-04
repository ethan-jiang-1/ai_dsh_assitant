---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-239：专项暖纸面底部输入遮罩仍显冷色底座，且深/浅色 `.dsha-nav-badge` 白色数字与琥珀底对比度不足

> 状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 在 `explore5.mjs` 实测进入真实专项会话（`html[data-dsha-surface="matter"]`）时：
   - 对话滚动区 `[data-conversation-scroll]` 呈现专项暖纸面底色（浅色 `rgb(248, 245, 239)` / `#f8f5ef`，深色 `rgb(27, 24, 20)` / `#1b1814`）；
   - 但底部粘性输入底座 `[data-composer-seat]` 计算样式 `background-image` 仍为 `linear-gradient(color(srgb 0 0 0 / 0) 0px, rgb(248, 249, 251) 36px)`（即 `--dsw-alias-bg-base` `#f8f9fb`），在暖纸对话区底部形成一条明显的冷灰/冷黑遮罩断层。
2. 左侧边栏底部图标右上角告警徽标 `.dsha-nav-badge` 在浅色与深色模式下均显示白色数字配亮琥珀底：
   - 浅色实测：`backgroundColor: rgb(221, 134, 41)`、`color: rgb(255, 255, 255)`（对比度约 2.7:1）；
   - 深色实测：`backgroundColor: rgb(247, 173, 49)`（`#f7ad31`）、`color: rgb(255, 255, 255)`（对比度约 1.9:1，明显低于 WCAG AA 4.5:1 / 3:1）。

## 复现线索

1. 根因位置：
   - [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L20-L32) 第 32 行仅覆写 `[data-conversation-content]` 与 `[data-conversation-scroll]` 的 `background: var(--dsha-matter-desk)!important`，未覆盖 `.composerSeat` 所消费的 `--dsw-alias-bg-base` 或 `[data-composer-seat]` 渐变。
   - [ConversationRoot.module.css](../../../vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationRoot.module.css#L487-L491) 的 `.root[data-phase='active'] .composerSeat` 使用 `linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-bg-base) 0%, transparent) 0px, var(--dsw-alias-bg-base) 36px)`。
   - [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L20-L26) 第 26 行 `.dsha-nav-badge` 硬编码 `background: var(--dsha-warn); color: #fff;`，而深色模式下 `--dsha-warn` 为亮黄琥珀 `#f7ad31`。
2. 隔离 CDP 探针输出（`explore5.mjs`）：
   - `[E5] matterComposerSurface: {"light":{"htmlSurface":"matter","scrollBg":"rgb(248, 245, 239)","seatBgImg":"linear-gradient(color(srgb 0 0 0 / 0) 0px, rgb(248, 249, 251) 36px)",...},"dark":{"htmlSurface":"matter","scrollBg":"rgb(27, 24, 20)",...}}`
   - `[E5] navBadgeContrast: {"light":{"bg":"rgb(221, 134, 41)","color":"rgb(255, 255, 255)"},"dark":{"bg":"rgb(247, 173, 49)","color":"rgb(255, 255, 255)"}}`

## 修复方案（候选，未选定）

- 在 `theme.ts` 中对 `html[data-dsha-surface="matter"]` 同步将 `--dsw-alias-bg-base`（或在 `[data-composer-seat]` 上直接覆写渐变终点色）设为 `var(--dsha-matter-desk)`，让输入区渐隐带融入纸面。
- `.dsha-nav-badge` 在默认亮琥珀告警底上改用高对比前景色（如深色底使用 `#18181b` 或深琥珀填充配 `#fff`），达到 WCAG AA 对比度标准。

## 修好定义

- `theme.ts` 为 `html[data-dsha-surface="matter"] [data-composer-seat]` 覆写顶部渐隐底色为 `var(--dsha-matter-desk)`；同时调整浅/深色 `.dsha-nav-badge`（含 `.info`）前背景配色达到 WCAG AA `>= 4.5:1` 对比度。
- 样式测试与实机 CDP 核验暖纸底部输入区融入纸面且深浅徽章对比度达标。

## 验收证据

- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 与 [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：专事暖纸面 `[data-composer-seat]` 覆写为暖纸渐变，`.dsha-nav-badge` 深浅色按 WCAG AA 配色。
