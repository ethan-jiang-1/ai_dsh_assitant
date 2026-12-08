---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-521：新建规则的自定义 ID 校验失败时字段藏在折叠 `<details>` 里，focus 静默 no-op

> 严重级别：P1（用户填了非法 ID，只看到横幅；出问题的字段在折叠区，程序 focus 无法聚焦不可见元素）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 routines-panel.tsx:78-84 focusFormField 直接 querySelector.focus()；:164-179 的自定义 ID 在无 open 状态、无 onToggle 的 <details> 内。
- 校验失败只 setFormError + focus；没有 details.open = true 或滚动。

## 根因（读码确认）

错误定位只做 focus，没有先展开承载字段的 disclosure；与座位表单 BUG-480 的修法不一致。

## 复现

1. 流程规则 → 新建规则 → 展开高级选项，填 Weekly Risk。
2. 保存规则；横幅出现，但高级选项仍折叠，焦点不落字段。

## 修复方案（选定）

formError 为 id 时把 details 打开（受控 open 状态）并 focus/scroll 到输入；座位表单同款处理。

## 修好定义

非法自定义 ID 保存后高级区展开、字段获得焦点；错误可读；正常保存不变。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
