---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-476：DSH 0.2.2 窄屏/移动端（`390×844`）下「记忆与成果」顶部「快速记住」栏不换行，输入框被压扁至 `128px`

> 严重级别：P1（移动端核心录入体验受损：DSH 0.2.2 正式全面适配 `< 768px` 移动端抽屉与设置页，但「记忆与成果」顶部的 `.dsha-quick-bar` 未做窄容器折行，在 `390×844` 视口下两个按钮霸占大半行宽，核心文本输入框被挤成 `128px` 窄条，连 8 个汉字都放不下）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP `MOBILE-390` 实证）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-c3-mobile-dark-offline.mjs` `MOBILE-390`）在 `390×844` 视口打开「记忆与成果」：
  - `memQuickGeom.quickBar`: `{ w: 337, h: 44, flexWrap: "nowrap" }`；
  - `memQuickGeom.quickInput`: `{ w: 128, h: 24 }`（占位文案「告诉主理人记住一条偏好或约定，回车即记…」被截断超过三分之二，输入极不顺手）。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 378–401 行 `.dsha-quick-bar` 默认 `flex-wrap: nowrap`，且未在 `.dsha-page-content` 的 `@container (max-width: 560px)` 下改为折行布局（让输入框独占首行全宽、下方放目标切换与「记住」按钮）。

## 复现

1. 将浏览器视口缩至移动端宽度（如 `390×844`）。
2. 从抽屉导航打开「记忆与成果」。
3. 观察顶部「快速记住」输入框仅剩 `~128px` 宽，难以阅读与输入偏好。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 为 `.dsha-page-content` 新增 `@container (max-width:560px)` 规则：让 `.dsha-quick-bar` 开启 `flex-wrap: wrap`，输入框容器 `flex: 1 1 200px` 独占首行宽裕空间，操作按钮自然排至右侧/次行；同时在移动端给 `.dsha-quick-bar input` 保持清晰字号避免挤压。

## 修好定义

1. 在 `390×844` 视口下，「记忆与成果」顶部「快速记住」输入框宽度 `>= 260px` 且零横向溢出。
2. 桌面宽屏（`>= 1024px`）继续保持单行紧凑排版不变。
3. 样式单测 + 实机 Chrome CDP `390×844` 复测全绿。

## 验收证据

- [`tests/client/companion-and-provenance.spec.ts`](../../../tests/client/companion-and-provenance.spec.ts)：校验 `@container (max-width:560px)` 下 `.dsha-quick-bar` 自动换行且输入容器 `flex:1 1 200px`。
- 实机 Chrome CDP `390×844` 移动端复测：`BUG-476 -> { ok: true, inputWidth: 292, barWidth: 337, barHeight: 82, overflow: 0 }`（较修复前 `64px`/`128px` 显著恢复且零横向溢出）。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
