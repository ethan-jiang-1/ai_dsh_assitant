---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-529：「记忆与成果」切 tab 不归零滚动，切到短分区时直接落在底部

> 严重级别：P1（从「全部」滚到底再切「资料库」，新页只显示底部 377px 位置，标题和首屏内容全部错过）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 CDP：dsha-*_pageScroll 在「全部」滚到 scrollTop=2883；点「资料库」后 scrollTop=377（新内容最大滚动值），可见标题集合为空。
- 源码 memory-hub-panel.tsx 的 switchTab 只 setTab/dirty guard/store.refresh，没有操作 .pageScroll。

## 根因（读码确认）

分区切换只换数据，不重置页面滚动容器；浏览器把旧 scrollTop 钳制到新内容最大值。

## 复现

1. 打开「记忆与成果 → 全部」，滚到底。
2. 点「资料库」。
3. 页面停在底部，需要手动滚回顶部。

## 修复方案（选定）

switchTab 成功后用面板根 firstElementChild（pageScroll）把 scrollTop 置 0，并聚焦当前 tab；保留搜索词。

## 修好定义

任一分区切换后 scrollTop 为 0；当前 tab 获得焦点；搜索词保留。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
