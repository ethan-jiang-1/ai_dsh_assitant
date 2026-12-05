---
status: 排查中
severity: P1
opened: 2026-12-05
---

# BUG-406：一级管理页（我的幕僚/记忆与成果/流程规则）漏接 `--dsh-frame-top-clearance`，在 macOS 折叠侧栏下与红绿灯及顶栏按钮重叠

> 严重级别：P1（macOS 桌面端收起左栏访问全部三个一级面板时，页面标题与顶栏操作区落入交通灯及 `shell.leading` 按钮下方被遮挡、无法点击）｜发现：2026-12-05（读码交叉核对 `vendor/dsh` 确认）｜状态：排查中

## 现象与现场证据
- 在 macOS 桌面端（`html[data-platform='darwin']`）收起左侧边栏后，打开「我的幕僚」「记忆与成果」或「流程规则」任一页面：
- DSH 窗口顶部交通灯与 `.leadingSeat`（`top: 11px; left: 88px; z-index: 15`）占据顶部 48px 安全区（`--dsh-frame-top-clearance: 48px`）。
- 本包三张一级页的 `.dsha-page-head` 仅有固定 `padding-top: 28px`，未叠加 `var(--dsh-frame-top-clearance, 0px)`，导致页面标题与顶栏按钮在较窄窗宽或滚动时直接撞进交通灯与 `shell.leading` 悬浮控件下方，被 `z-index: 15` 遮盖不可点。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 319–326 行定义 `.dsha-page-head { padding-top: 28px; }`，全文件未引用 `--dsh-frame-top-clearance`。
- 对照 [`vendor/dsh/packages/client/ui-layout/src/client/AppFrame.module.css`](../../vendor/dsh/packages/client/ui-layout/src/client/AppFrame.module.css) 第 81–90、207–215 行及同级原生面板（`vendor/dsh/packages/client/ui-schedule/src/client/TaskManagerPage.module.css` 第 63–65 行）：原生一级页均显式声明 `:global([data-platform='darwin']) .pageHeading { padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px)); }`。

## 复现
1. 在 macOS 桌面端（或于浏览器 DevTools 给 `<html>` 设 `data-platform="darwin"` 与 `--dsh-frame-top-clearance: 48px` 模拟）收起左侧边栏。
2. 依次点击左下角「记忆」「规矩」「幕僚」进入三张一级页，并将窗口宽度调至 ≤ 1000px。
3. 观察顶部 `<h1>` 标题与右侧操作按钮（如 `+ 新增专席`）：起点位于 `y = 28px`，与顶部 48px 窗口控制区及 `.leadingSeat` 重叠遮挡。

## 修复方案（候选，未选定）
- 方案 A（与原生同级页保持逐字一致）：在 `theme-styles.ts` 为 `html[data-platform="darwin"] .dsha-page-head` 增加 `padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px))`（并对 `.dsha-cab-body` 同理适配）。代价：Web 与非 macOS 零变化，2 行 CSS 与原生 `Automations` 页完全齐平。
- 方案 B（在 `.dsha-page` 顶部增加 `data-window-drag` 固定高度安全条）：在 `darwin` 平台下由独立顶部安全条占据 `var(--dsh-frame-top-clearance, 0px)` 再接滚动容器。代价：还能防止滚动内容穿过交通灯背后并提供拖拽区，但需微调页面 flex 结构。
