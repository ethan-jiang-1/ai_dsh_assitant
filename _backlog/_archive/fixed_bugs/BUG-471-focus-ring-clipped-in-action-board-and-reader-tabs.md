---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-471：左栏行动看板 `.dsha-board-scroll` 与右栏溯源阅读器 `.dsha-reader-tabs` 裁切键盘焦点环（`ringCutBy` 命中）

> 严重级别：P1（全站键盘可达性缺损：左栏全部 20+ 条事项/话题按钮左侧焦点环被 `.dsha-board-scroll` 裁断，右栏溯源阅读器文件标签栏底部焦点环被 `.dsha-reader-tabs` 裁断，键盘 Tab 导航时焦点环残缺）｜发现：2026-12-07（新落地 DSH 0.2.2 `ringCutBy` 几何探针在实机 Chrome CDP `PROBE-6` / `Z7-READER-DEEP` 实证）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-deep-charters.mjs` `PROBE-6-RINGS-MENUS`）：客厅/记忆/规矩/幕僚四页全部 20 个 `.dsha-board-item` 聚焦时均触发 `ringCutBy`：`outline: "rgb(65, 118, 230) auto 2px", cutBy: ["dsha-board-scroll(L)"]`。
- 实机 Chrome CDP（`probe-zone1-to-5.mjs` `Z7-READER-DEEP`）：右栏溯源阅读器全部 `.dsha-reader-tab` 聚焦时 `rBot: 117, prBot: 118`（2px 焦点环下延至 `119 > 118`），被 `.dsha-reader-tabs`（`overflow-y: hidden`）下缘裁切。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts)：
  - `.dsha-board-scroll`（第 2071–2079 行）设了 `overflow-y: auto; padding-right: 4px;` 却无左侧与上下内边距，紧贴左缘的 100% 宽 `.dsha-board-item` 外扩 2px 焦点环必然越出滚动裁剪盒；
  - `.dsha-reader-tabs`（第 59–69 行）设了 `padding: 8px 14px 0; overflow-x: auto; overflow-y: hidden;`，导致 `.dsha-reader-tab` 底部紧贴裁剪盒底边，焦点环底边被裁切。

## 复现

1. 打开 Web UI，按 `Tab` 键将焦点移入左栏「手头的事」任意事项按钮。
2. 打开一份多文件交付物到右栏「溯源阅读」，按 `Tab` 将焦点移到文件标签按钮。
3. 实测两处焦点环均被父级滚动容器裁切（`ringCutBy` 检出）。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts)：
  - 为 `.dsha-board-scroll` 补充 `padding: 3px 4px 3px 3px;`；
  - 为 `.dsha-reader-tabs` 补充底部焦点余量 `padding: 8px 14px 3px;` 并给 `.dsha-reader-tab:focus-visible` 设 `outline-offset: -2px;`（或足够内边距确保 `r.bottom + pad <= pr.bottom`）。

## 修好定义

1. 实机 Chrome CDP `ringCutBy` 巡检左栏所有 `.dsha-board-item` 与右栏 `.dsha-reader-tab` 裁切数为 `0`。
2. 样式单测与 `pnpm check:ui`（含 `walk:dirty` 9 项几何不变量）全绿。

## 验收证据

- [`tests/client/companion-and-provenance.spec.ts`](../../../tests/client/companion-and-provenance.spec.ts)：校验 `.dsha-board-scroll` 安全内边距 `padding:3px 4px 3px 3px` 及 `.dsha-reader-tab:focus-visible` `outline-offset:-2px` 内收焦点环规则。
- 实机 Chrome CDP 复测：`BUG-471-board -> { ok: true, padLeft: 3, padTop: 3 }`；`BUG-472+471-reader -> { ok: true, tabPadBottom: 3, hasTab: true }`。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
