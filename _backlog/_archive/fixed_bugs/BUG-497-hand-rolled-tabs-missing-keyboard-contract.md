---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-497：记忆与阅读器手写 `role="tab"` 缺少方向键、roving tabindex 与 `tabpanel`，ARIA 语义名不副实

> 严重级别：P1（两处都把控件宣告为 tab 却只实现点击；读屏用户按方向键无反应，切换后没有 tabpanel 可落点，只能从页面顶部重新导航）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 CDP（`runtime/tmp/explore/evidence2/evidence2.json`）：记忆面板六个 `role="tab"` 的 `tabIndex` 全为 `null`（默认 0），`tabpanels: 0`；聚焦「全部」按 ArrowRight 后 `activeTestid` 仍是 `dsha-memhub-tab-all`，选中项不变。
- 阅读器 `source-linked-reader.tsx` 的 `tabBtn` 同样只有 `role="tab"` + `aria-selected`，没有 `aria-controls`/`tabIndex`/`onKeyDown`；摘要与证据区没有 `role="tabpanel"`。
- 原生 `SegmentedTabs` 已提供左/右/Home/End 与 roving tabindex，但本包未使用。

## 根因（读码确认）

手写 tab 只复制了 `role` 与选中态，没有实现 WAI-ARIA tabs 的键盘模型与面板关联；两个条带各自维护状态，没有共享 key handler。

## 复现

1. 进入「记忆与成果」，聚焦「全部」。
2. 按 ArrowRight / End：焦点与选中项都不动。
3. 进入右栏阅读器，聚焦「核验结论与事实」，按 ArrowRight：同样不动；`document.querySelectorAll('[role="tabpanel"]').length === 0`。

## 修复方案（选定）

为两处 tablist 增加统一的键盘处理：ArrowLeft/ArrowRight 循环、Home/End 跳首尾；选中 tab `tabIndex=0`，其余 `-1`；每个 tab 有 `id` 与 `aria-controls`，对应内容区 `role="tabpanel"` + `aria-labelledby`；切换后聚焦新选中 tab。

## 修好定义

两个 tablist 均支持方向键/Home/End；只有选中项在 Tab 序列中；每个 tab 有 `aria-controls` 且目标存在；至少一条行为 spec 覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
