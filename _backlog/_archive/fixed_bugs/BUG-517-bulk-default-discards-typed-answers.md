---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-517：「全部按默认确认」丢弃用户已输入的逐项答复，直接按默认提交

> 严重级别：P1（用户逐项写好决定后点批量确认，请求不带 answers，已输入内容丢失且无法恢复）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 contract/cards.tsx:196-207：bulk 按钮 run(store.answerMatterPendingItems({ matterId }))，没有传 answers；逐行按钮 :227 正确传 { itemId, answer }。
- answers 已在 renderMatterPendingBlock 的 props 中，bulk 路径完全忽略。

## 根因（读码确认）

批量确认走“全部默认”语义，没有把已输入答案并入请求；成功后面板卸载，输入不可恢复。

## 复现

1. 打开含 ≥2 个 pending item 的事项。
2. 在第一行输入非默认答案，不点「回复」。
3. 点「全部按默认确认」；观察按默认落盘，输入丢失。

## 修复方案（选定）

bulk 请求携带 answers（未填的留空走默认），或在有已输入内容时弹“将丢弃未发送答复”确认；优先发送已输入值。

## 修好定义

已输入答案不会被静默丢弃；bulk 成功后的落盘内容与输入一致；空输入仍走默认。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
