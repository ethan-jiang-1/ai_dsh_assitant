---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-491：右栏溯源阅读点击/回车「事实」后按钮卸载，焦点掉到 `<body>`，来源证据无焦点与播报

> 严重级别：P1（阅读器窄栏中点击带引用的事实时会切到证据页并卸载当前按钮；键盘用户失去阅读位置，读屏用户不知道新证据已出现）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 CDP（`runtime/tmp/explore/evidence2/evidence2.json`）：打开交付文档右栏阅读器，`button[data-testid^="dsha-reader-fact-"]` 的 `focusedBefore: true`；点击后 `activeTag: "BODY"`、`activeTestid: null`、`evidenceSelected: "true"`、`factStillThere: false`。
- 阅读器根有 `tabIndex={-1}` 与 `onKeyDown`，但事实点击路径没有把焦点交给证据面板；`readerBody` 只做 `scrollIntoView`，没有 `focus()` 或 `aria-live`。

## 根因（读码确认）

`source-linked-reader.tsx` 中事实按钮的 `onClick` 调用 `reader.onSelectFact(f.id); if (!wide) setPane('evidence')`；`showSummary` 在 `pane === 'evidence'` 时变为 false，`summaryNodes` 整块卸载，被聚焦的按钮随之消失。实现没有在切换后把焦点移到证据面板/新来源高亮，也没有 live region。

## 复现

1. 打开任一含引用事实的交付文档（右栏阅读器，非全屏）。
2. 按 Tab 聚焦到带引用的事实按钮，按 Enter。
3. 观察面板切到「算术表与原文行号」，但 `document.activeElement === document.body`，下一次 Tab 从页面顶部重新开始。

## 修复方案（选定）

在 `source-linked-reader.tsx` 切到 `evidence` 后 `requestAnimationFrame` 将焦点移到证据面板（或 `[data-dsha-src-hl]`），给证据面板加 `tabIndex={-1}` 与 `aria-live="polite"`；若 `wide` 下不卸载，则按同一路径聚焦来源高亮。

## 修好定义

点击带引用事实后，焦点落在证据面板或来源高亮上，而不是 `<body>`；证据面板可被读屏播报；窄栏与宽栏两条路径一致；`Tab` 不回到页面顶部。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
