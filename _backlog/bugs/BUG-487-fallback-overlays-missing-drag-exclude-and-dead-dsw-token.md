---
status: 排查中
severity: P1
opened: 2026-12-07
---

# BUG-487：DSH 0.2.2 降级浮层缺失 `data-window-drag-exclude` 且 `.dsha-toast-fb` 引用上游不存在的 `--dsw-bg-elevated` 变量

> 严重级别：P1（DSH 0.2.2 macOS 桌面窗口拖拽破坏 + 死 CSS 变量：DSH 0.2.2 `window-drag-regions` 取消了全局自动 `no-drag`，明确要求覆盖浮层显式声明 `data-window-drag-exclude` 否则在 macOS 桌面重叠顶栏时会误拖窗口而非响应点击；同时全仓 Token 对账发现 `.dsha-toast-fb` 引用了 DSH 0.2.2 中不存在的 `--dsw-bg-elevated`，且 `brand-and-home.ts` 残留唯一一处脆弱的 `[class*="railMark"]` CSS-module 耦合）｜发现：2026-12-07（第三轮 `vendor/dsh` 455 Token 自动化对账与 DSH 0.2.2 `base.css` 迁移核对）｜状态：排查中

## 现象与现场证据

- 自动化 Token 核对脚本对比 `vendor/dsh/packages/client/{ui-theme,web}/src/` 全部 455 个 `--dsw-*` 变量与本仓 `src/client/` 引用，唯一缺失命中：
  - `packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts:911`: `background:var(--dsw-bg-elevated,#1f2937);`（在 DSH 0.2.2 中不存在，退化为硬编码 `#1f2937`）。
- 读码 `vendor/dsh/packages/client/web/src/base.css:67-107` 与 `plugin-migration-0.2.1-to-0.2.2/06-user-experience-ui-and-ux.md`：
  - 0.2.2 起 `html[data-platform='darwin']` 仅在 `[data-window-drag]`、`[data-window-drag-controls]`、`[data-window-drag-exclude]` 与 `body > :not(#root)` 应用 `no-drag`；
  - [`packages/dsh-smart-assistant/src/client/chrome/primitives.ts`](../../packages/dsh-smart-assistant/src/client/chrome/primitives.ts) 第 110、118、164、177 行的降级 `NMenu`（`.dsha-card-menu`）、`NModal`（`.dsha-modal-fb`）与 `Toast`（`.dsha-toast-fb`/`.dsha-toast-stack`）均渲染在 `#root` 内且未声明 `data-window-drag-exclude`！

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 911 行沿用旧命名 `--dsw-bg-elevated`（DSH 0.2.2 标准浮层背景为 `--dsw-alias-bg-overlay` + 边框 `--dsw-alias-border-l2` + 文字 `--dsw-alias-label-primary`）。
- [`packages/dsh-smart-assistant/src/client/chrome/primitives.ts`](../../packages/dsh-smart-assistant/src/client/chrome/primitives.ts) 降级浮层未适配 DSH 0.2.2 `window-drag-regions` 契约，缺失 `data-window-drag-exclude`。

## 复现

1. 在 macOS 桌面模式（`html[data-platform="darwin"]`）下触发降级 `NModal` / `NMenu` / `Toast` 覆盖顶栏 `header[data-window-drag]` 区域：因未标 `data-window-drag-exclude`，命中区域继承窗口拖拽或未从顶栏减去拖拽矩形。
2. 检查 `.dsha-toast-fb` 计算背景：无法解析 `--dsw-bg-elevated`，浅色模式下突兀退化为硬编码 `#1f2937` 黑块。

## 修复方案（候选，未选定）

- 方案 A（推荐）：
  1. 在 `theme-styles.ts` 将 `.dsha-toast-fb` 背景/文字/边框迁至 DSH 0.2.2 标准语义变量（`var(--dsw-alias-bg-overlay)`、`var(--dsw-alias-label-primary)`、`var(--dsw-alias-border-l2)`、`var(--dsha-accent)`）；
  2. 在 `primitives.ts` 为降级 `NMenu`（`.dsha-card-menu`）、`NModal`（`.dsha-modal-fb`）与 `Toast`（`.dsha-toast-fb` / `.dsha-toast-stack`）显式加上 `'data-window-drag-exclude': ''`；
  3. 增加测试断言 `src/client/` 中所有 `--dsw-*` 变量全部存在于当前 `vendor/dsh` 主题契约且降级浮层均带 `data-window-drag-exclude`。
  - 代价：零风险，直接根除死 CSS Token 与桌面拖拽回归。
- 方案 B：仅替换 `--dsw-bg-elevated`。
  - 代价：遗留 macOS 桌面浮层拖拽冲突。
