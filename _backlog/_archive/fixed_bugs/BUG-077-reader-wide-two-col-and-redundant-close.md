---
status: 已修
severity: P2
opened: 2026-11-28
---

# BUG-077：右栏溯源阅读器全屏模式未做左右双栏对照，且头部存在冗余「关闭」按钮

> 严重级别：P2（次要）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check` 与无头 Chrome CDP 实机走查（`fix-10` / `fix-11`）｜去向：none（既定原型交互对齐）
> 可关闭：是

## 症状

1. 实机走查 `24-reader-fullscreen.png` 显示：点击 DSH 原生右栏「全屏」按钮后，`SourceLinkedReader` 仍将「事实/假设/建议」和「机械复核表/脚本/原文」单列竖排拉满整屏，无法像原型那样左看结论、右看原文对照阅读。
2. 实机走查 `19-reader-summary.png` 与 `20-reader-evidence.png` 显示：DSH 原生右栏 Tab 已有 `交付溯源阅读 ×` 关闭按钮，下方阅读器标题栏又额外渲染了一个「关闭」按钮，交互冗余。

## 根因（已确认）

1. [source-linked-reader.ts](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts#L24-L64) 在 `wide === true` 时未拆分左/右两列容器，[theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L11) 亦无 `.dsha-reader-wide` 的两栏 grid 规则。
2. `SourceLinkedReader` 头部保留了额外的 `关闭` 按钮（同时 `useEffect` 已绑定 `Escape` 键与 `tab.actions.close()`）。

## 复现

1. 打开任意交付物至右栏溯源阅读器，观察标题栏出现两个关闭入口；点击右栏「全屏」按钮，观察全部区块仍纵向单列排列。

## 修复关联

- `packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts`
- `packages/dsh-smart-assistant/src/client/chrome/theme.ts`
- `tests/client/cabinet-ui-slots.spec.ts`

## 修好定义

1. `wide === true` 时 `SourceLinkedReader` 渲染左右两栏对照（`.dsha-reader-wide`，左列结论/事实/假设/建议，右列机械复核表/脚本/原文），窄栏保持双 Tab 视图。
2. 移除阅读器头部冗余的「关闭」按钮（保留 `Escape` 关闭键与原生 Tab `×`）。
3. 客户端单测（校验 `wide` 双栏容器与无冗余按钮）及实机全屏/窄栏 CDP 截图验证通过。

## 验收证据

- 单测：[tests/client/cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证 `.dsha-reader-wide`、2 个 `.dsha-reader-col` 及无冗余「关闭」按钮；
- 实机 CDP 截图：`fix-10-handoff-hero-reader.png`（`hasRedundantClose: false`）、`fix-11-reader-fullscreen-2col.png`（`readerCols: 2`、`hlCount: 3` 左右双栏对照）。
