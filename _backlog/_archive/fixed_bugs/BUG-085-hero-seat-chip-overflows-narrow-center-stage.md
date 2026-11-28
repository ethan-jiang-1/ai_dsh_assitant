---
status: 已修
severity: P1
opened: 2026-11-28
---

# BUG-085：右栏狭窗打开时空白会话 Hero 席位胶囊撑破中栏，底部出现横向滚动条

> 严重级别：P1（重要）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check`（73 tests / 17 gates）与无头 Chrome CDP `1500×960` / `1200×760` 双视口实测（`centerOverflowPx = 0`、`chipWithinRow = true`）｜去向：none（既定窄屏布局对齐）
> 可关闭：是

## 症状

从「交付物」进入未对话或处于空白 Hero 页的席位并展开右侧「溯源阅读」边栏时（实机 CDP 证据：`runtime/tmp/v2-ux-hunt/shots/h10-reader-broken-citation.png`、`h11-reader-switch-deliverable.png`、`h16-dark-reader-narrow.png`），中间空白舞台中的 `.dsha-hero-seat` 胶囊宽度未被压缩，向右一直顶到右栏分隔线，导致中栏底部出现明显横向滚动条。

## 根因（已确认）

1. `vendor/dsh` `ConversationRoot.module.css` 中 `.heroOptions` 使用 `flex: none`（拒绝收缩）且 `.heroWorkspaceRow` 默认不换行；
2. [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 中 `.dsha-hero-seat` 与 `.dsha-hero-role` 缺少弹性收缩与父行换行兜底，导致在被右栏压缩后的中栏（`393px`–`538px`）内整行保持 `571px` 撑破滚动容器。

## 复现

1. 打开「幕僚与档案 → 交付物」，点击由尚未对话席位（如 `财务与数据官`）撰写的交付物上的「切回会话并在右栏溯源阅读」。
2. 在 `1500×960`（或 `1200×760`）窗口下观察中栏：右侧胶囊顶出输入区宽度，中栏底部出现横向滚动条。

## 修复关联

- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts)（在不触碰 `vendor/dsh` 前提下，通过 `[class*="heroWorkspaceRow"]:has(.dsha-hero-seat)` 启用安全折行、`[class*="heroOptions"]:has(.dsha-hero-seat)` 改为 `flex: 0 1 auto; min-width: 0; max-width: 100%; overflow: hidden`，配合 `.dsha-hero-seat` 与 `.dsha-hero-role` 弹性省略）
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 优化 `.dsha-hero-seat` 与 `.dsha-hero-role` 布局与收缩规则，确保右栏窄模式打开时中栏空白舞台无横向滚动条、胶囊完整收束在安全宽度内。
2. 实机 CDP 验证 `1500×960` 与 `1200×760` 下打开右栏时中栏 `scrollWidth <= clientWidth`，并通过 `pnpm check`。

## 验收证据

- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 校验主题样式注入包含 `.heroOptions` 收缩与 `.heroWorkspaceRow` 折行规则；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-082-085-cdp/report.json`）：
  - `1500×960`：`scrollW = 538`、`clientW = 538`（`centerOverflowPx = 0`），`chipRight = 802 <= scrollRight = 823`，`chipWithinRow = true`；
  - `1200×760`：`scrollW = 393`、`clientW = 393`（`centerOverflowPx = 0`），`chipRight = 657 <= scrollRight = 678`，`chipWithinRow = true`。
