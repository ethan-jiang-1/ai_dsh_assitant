---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-502：原始档案读取失败后没有面板内重试，页面刷新也不重发，编辑器永久禁用

> 严重级别：P1（一次网络抖动或宿主 5xx 就把唯一原始档案入口打成只读空框；用户只能关闭面板/切换文件，界面上没有恢复路径）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 CDP（`runtime/tmp/explore/evidence2/evidence2.json`）：离线后选另一个文件，出现「网络连接失败…」、`dsha-file-editor.disabled === true`；恢复网络并点击面板「刷新」后，notice 清空但编辑器仍 `disabled === true`，`retryButtons` 只出现过原生「连接异常，刷新重试」，面板内没有重试。
- 源码 `cabinet-panel.tsx` 的文件读取 effect 依赖 `[tab, fileKey, latestText]`；`latestText` 是稳定 ref，页面 `store.refresh()` 不会改变这些依赖，因此不会重发文件请求。

## 根因（读码确认）

文件读取被建模为“切换到该文件时的一次性副作用”，没有可重入的加载令牌；错误分支只设置 `fileLoad = { state: 'error' }`，没有把“重试”作为显式 action。

## 复现

1. 进入「我的幕僚 → 高级设置 → 原始档案编辑」。
2. 断网，切换文件：出现错误，编辑器禁用。
3. 恢复网络，点面板「刷新」：错误消失，但编辑器仍禁用；没有“重试读取”按钮。

## 修复方案（选定）

增加 `fileReloadTick` 状态并纳入读取 effect 依赖；错误 banner 内提供 `重试读取` 按钮（`data-testid="dsha-file-retry"`）递增 tick；读取成功后清错误并恢复编辑器；切换文件/页签仍走原逻辑。

## 修好定义

错误态有面板内重试按钮；点击后重新发起 `/api/cabinet.file`；成功后编辑器恢复可编辑、错误消失；失败时错误仍可见；中英文文案齐全。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
