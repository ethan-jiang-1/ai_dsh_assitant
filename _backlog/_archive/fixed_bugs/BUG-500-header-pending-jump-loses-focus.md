---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-500：头部「N 项等你拍板」按钮切 tab 后不移动焦点，键盘/读屏用户得到一次“死点击”

> 严重级别：P1（按钮承诺带用户去答复待拍板项；实际只点了一个 tab 并滚动，不聚焦目标，下一次 Tab 仍在头部，读屏也无提示）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `conversation/sidebar-slots.tsx` 的 `openMatterPending`：查找含「进展与成果」/「Progress」文本的 `role=tab`，`el.click()` 后用 `setTimeout` 对 `[data-testid="dsha-view-pending-<matterId>"]` 做 `scrollIntoView`，没有 `focus()`。
- 目标区块在 `matter-cards.tsx` / `session-views.tsx` 中不是可聚焦元素；切换后 `document.activeElement` 仍是原按钮或 body。

## 根因（读码确认）

跳转只做视觉滚动，没有把焦点交给目标区块；目标区块也没有 `tabIndex={-1}`；tab 匹配还依赖中英文文本，属于第二重脆弱点。

## 复现

1. 在一个有待拍板项的专事中，聚焦头部 `[data-testid="dsha-header-matter-tag"]`。
2. 按 Enter。
3. 观察 tab 切到「进展与成果」，但焦点仍在头部按钮/body，目标项未获得焦点，读屏无播报。

## 修复方案（选定）

给 pending 区块加 `tabIndex={-1}` 与 `id`/`data-testid`；跳转后用 `requestAnimationFrame` 聚焦该区块并 `scrollIntoView({ block: 'nearest' })`；tab 匹配改用稳定的 `data-testid`/`data-conversation-tab`，不再依赖中文文本。

## 修好定义

触发后焦点落在待拍板区块（或其中第一个可操作项）；读屏播报区块标题；中英文路径都工作；不再依赖 `textContent.includes` 匹配 tab。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
