---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-487：DSH 0.2.2 降级浮层缺失 `data-window-drag-exclude` 且 `.dsha-toast-fb` 引用上游不存在的 `--dsw-bg-elevated` 变量

> 严重级别：P1（DSH 0.2.2 macOS 桌面窗口拖拽破坏 + 死 CSS 变量：DSH 0.2.2 `window-drag-regions` 取消了全局自动 `no-drag`，明确要求覆盖浮层显式声明 `data-window-drag-exclude` 否则在 macOS 桌面重叠顶栏时会误拖窗口而非响应点击；同时全仓 Token 对账发现 `.dsha-toast-fb` 引用了 DSH 0.2.2 中不存在的 `--dsw-bg-elevated`，且 `brand-and-home.ts` 残留唯一一处脆弱的 `[class*="railMark"]` CSS-module 耦合）｜发现：2026-12-07（第三轮 `vendor/dsh` 455 Token 自动化对账与 DSH 0.2.2 `base.css` 迁移核对）｜状态：已修 ｜ 审查：agent — 机械门禁与实机 CDP 复测全绿 ｜ 去向：none

## 现象与现场证据

- 自动化 Token 核对脚本对比 `vendor/dsh/packages/client/{ui-theme,web}/src/` 全部 455 个 `--dsw-*` 变量与本仓 `src/client/` 引用，唯一缺失命中：
  - `packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts:911`: `background:var(--dsw-bg-elevated,#1f2937);`（在 DSH 0.2.2 中不存在，退化为硬编码 `#1f2937`）。
- 读码 `vendor/dsh/packages/client/web/src/base.css:67-107` 与 `plugin-migration-0.2.1-to-0.2.2/06-user-experience-ui-and-ux.md`：
  - 0.2.2 起 `html[data-platform='darwin']` 仅在 `[data-window-drag]`、`[data-window-drag-controls]`、`[data-window-drag-exclude]` 与 `body > :not(#root)` 应用 `no-drag`；
  - [`packages/dsh-smart-assistant/src/client/chrome/primitives.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/primitives.ts) 第 110、118、164、177 行的降级 `NMenu`（`.dsha-card-menu`）、`NModal`（`.dsha-modal-fb`）与 `Toast`（`.dsha-toast-fb`/`.dsha-toast-stack`）均渲染在 `#root` 内且未声明 `data-window-drag-exclude`！

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 911 行沿用旧命名 `--dsw-bg-elevated`（DSH 0.2.2 标准浮层背景为 `--dsw-alias-bg-overlay` + 边框 `--dsw-alias-border-l2` + 文字 `--dsw-alias-label-primary`）。
- [`packages/dsh-smart-assistant/src/client/chrome/primitives.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/primitives.ts) 降级浮层未适配 DSH 0.2.2 `window-drag-regions` 契约，缺失 `data-window-drag-exclude`。

## 复现

1. 在 macOS 桌面模式（`html[data-platform="darwin"]`）下触发降级 `NModal` / `NMenu` / `Toast` 覆盖顶栏 `header[data-window-drag]` 区域：因未标 `data-window-drag-exclude`，命中区域继承窗口拖拽或未从顶栏减去拖拽矩形。
2. 检查 `.dsha-toast-fb` 计算背景：无法解析 `--dsw-bg-elevated`，浅色模式下突兀退化为硬编码 `#1f2937` 黑块。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/chrome/primitives.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/primitives.ts) 为降级 `NMenu`（`.dsha-card-menu`）、`NModal`（`.dsha-modal-fb`）与 `Toast`（`.dsha-toast-fb`/`.dsha-toast-stack`）补齐 `data-window-drag-exclude`；在 [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 将 `.dsha-toast-fb` 死令牌 `--dsw-bg-elevated` 替换为真实 DSH 0.2.2 令牌 `--dsw-alias-bg-overlay`、`--dsw-alias-label-primary`、`--dsw-alias-border-l2`。

## 修好定义

1. 全部降级浮层均携带 `data-window-drag-exclude`，在桌面可拖拽顶栏上保持可点击。
2. `theme-styles.ts` 不再引用不存在的 `--dsw-bg-elevated` 令牌。

## 验收证据

- [`tests/client/ux-invariants-contracts.spec.ts`](../../../tests/client/ux-invariants-contracts.spec.ts)：`UX Contract 5` 验证降级 `NMenu`/`NModal`/`Toast` 均带 `data-window-drag-exclude` 且 `ALL_CABINET_THEME_CSS` 零 `--dsw-bg-elevated`。
- `pnpm check`（544/544 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
