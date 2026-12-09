---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-512：点击交付文档卡打开右栏阅读器后焦点掉到 `<body>`，键盘用户失去阅读上下文

> 严重级别：P1（阅读器虽在右栏打开，但焦点落到 body；下一次 Tab 从页面顶部重来，读屏也没有“阅读器已打开”的提示）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 CDP：打开「记忆与成果 → 交付文档」后点击第一张卡，结果 { panel:false, reader:true, active:'BODY' }；阅读器打开，但焦点不在阅读器内。
- 源码 contract/navigation.ts 的 openRightTabForSession 打开右栏资源后没有把焦点交给新区域；SourceLinkedReader 根虽有 tabIndex={-1}，但此前没有在挂载时聚焦。
- 宿主布局会在 openSession 后把主面板切回会话（面板卸载），这是布局行为；本卡的缺陷是阅读器没有接管焦点与播报。

## 根因（读码确认）

右栏阅读器挂载时没有接管焦点；宿主布局在主面板切换后卸载焦点所在节点，焦点因此落到 body。

## 复现

1. 记忆与成果 → 交付文档。
2. 用键盘聚焦一张交付卡并按 Enter。
3. 观察右栏阅读器打开，但焦点掉到 body；下一次 Tab 从页面顶部开始。

## 修复方案（选定）

openDeliverableInReader 在目标 session 已是当前主会话时跳过 openSession；交付卡只打开右栏 tab，不关闭当前面板。打开后按 BUG-526 聚焦阅读器。

## 修好定义

点击交付卡后面板保持打开、焦点可继续、右栏阅读器打开；切换非当前 session 的路径仍正确。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
