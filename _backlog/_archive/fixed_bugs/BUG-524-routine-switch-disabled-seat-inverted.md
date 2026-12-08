---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-524：负责席位已停用时，规则开关恰好变为可点且语义反转：显示关、名为「暂停」、点击却报「已开启」

> 严重级别：P1（用户停用一个席位后，规则开关仍在可交互状态；点击产生假成功 toast，状态不变）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 routines-panel.tsx:209-214：checked={r.enabled && !seatDisabled}；disabled={busyId != null || (seatDisabled && !r.enabled)}；aria-label 用 r.enabled ? 暂停 : 开启。
- 当 r.enabled=true 且 seatDisabled=true：checked=false、disabled=false、名称“暂停”；点击发送 enabled:true，host 返回同值成功，toast“已开启”，开关仍关。
- 同卡下方的「已停用 · 已暂停」标签与控件状态矛盾；立即试跑已正确禁用，toggle 没跟上。

## 根因（读码确认）

控件用“显示值 + 原始值”两套状态，disabled 条件把恰好矛盾的分支放行；没有把 seatDisabled 作为独立禁用原因。

## 复现

1. 创建/启用一条 manual 规则，再停用其负责席位。
2. 回到流程规则，点该规则的开关。
3. 观察 toast“已开启”但开关仍关；或 schedule 规则得到 422。

## 修复方案（选定）

seatDisabled 时 toggle 一律 disabled 并显示“负责席位已停用 · 已暂停”；点击不应发请求或应被 host 明确拒绝；名称与可见状态一致。

## 修好定义

席位停用时开关不可误导性点击；状态与 aria 一致；启用席位后恢复；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
