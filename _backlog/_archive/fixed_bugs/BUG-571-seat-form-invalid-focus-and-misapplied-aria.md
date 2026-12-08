---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-571：席位保存失败不聚焦首个错误字段，且 aria-invalid 被错误地挂在显示名/原始档案上

> 严重级别：P1（错误不可定位；读屏被告知一个无关字段无效）｜发现：2026-12-09（源码审计 + 实机/DOM 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- cabinet-panel.tsx:389-407 submitDraft 校验只 setNotice；没有字段级 focus/aria-invalid。
- :716 显示名输入与 :933 原始档案 textarea 用 banner.tone==='err' 统一标 aria-invalid，任何错误都会误标。
- 实机空表单保存后 activeElement=body，只有显示名带 aria-invalid。

## 根因（读码确认）

校验结果只有一段 prose；invalid 状态没有和具体字段绑定。

## 复现

1. 团队 → 新增席位，直接点保存。
2. 观察错误条出现，但焦点在 body，显示名被标 invalid；换颜色/目录错误仍标显示名。

## 修复方案（选定）

submitDraft 返回 {field,message}；打开 advanced details 并 focus/aria-invalid/aria-describedby 到具体字段；移除无关字段的 invalid。

## 修好定义

- 卡面修复方案落地；键盘/读屏可完成对应路径，或失败动作有可见/可听反馈。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小行为/可访问性断言。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
