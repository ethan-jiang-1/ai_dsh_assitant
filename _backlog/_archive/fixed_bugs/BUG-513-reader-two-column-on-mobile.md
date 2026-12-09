---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-513：右栏阅读器在 <768px 被宿主自动全屏后仍用 2 列，390px 下每列仅 171.5px 且页签消失

> 严重级别：P1（手机上阅读器正文与证据并排，各 172px；代码块每行都要横向滚动；原本的「核验结论/算术表」切换在 wide 模式被隐藏）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 CDP 390×844：打开交付卡后 reader 宽 389；[data-dsha-reader-body] gridTemplateColumns = "171.5px 171.5px"，两个 [data-dsha-reader-col] 各 172px；[data-testid^=dsha-reader-tab-] 可见数量为 0。
- 源码 reader-tab.tsx:160 把 sidebar.fullscreen 传给 SourceLinkedReader；vendor ui-sidebar-right 在 viewportWidth < 768 时 autoFullscreen=true。
- source-linked-reader.tsx:74-75 在 wide 下同时 showSummary/showEvidence；:231 只在 !wide 渲染页签。

## 根因（读码确认）

wide 被当成“桌面全屏双栏”，但宿主在窄屏自动全屏也传 true；布局没有按实际可用宽度降级。

## 复现

1. 390×844 打开任一含核验页的交付。
2. 观察两列各 172px、页签消失、代码/表格横向滚动。

## 修复方案（选定）

SourceLinkedReader 以自身容器宽度（或传入 compact 标志）决定单列/双列；窄屏保留单列与页签切换，不依赖 sidebar.fullscreen 单一布尔。

## 修好定义

390/720 下阅读器单列、页签可见；≥1024 全屏仍可双列；代码块不被迫逐行横滚。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
