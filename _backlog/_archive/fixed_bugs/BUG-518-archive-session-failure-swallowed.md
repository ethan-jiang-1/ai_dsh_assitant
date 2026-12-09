---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-518：「办完归档」吞掉 archiveSession 失败并仍 toast 成功，事项已关闭但会话未归档

> 严重级别：P1（closeMatter 成功、archiveSession 失败时会话仍活着，用户却看到“已办完归档”）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 contract/cards.tsx:344-356：await archiveSession(...).catch(() => {}) 后无条件 toastOk(已办完归档…)。
- 同一 helper 被头部、session 视图、brand 快捷键共用。

## 根因（读码确认）

归档两步串成一条 Promise，第二步失败被吞；成功 toast 不等待/不校验第二步。

## 复现

1. 在有未归档会话的专事点「✓ 办完归档」。
2. 让 archiveSession 抛错（权限/忙/网络）。
3. toast 仍说已归档，左栏事项关闭，但会话仍在原生列表。

## 修复方案（选定）

archiveSession 失败时 toastWarn 并返回 false；若 closeMatter 已成功，给出“已结案但会话归档失败，可重试”；或先 archive 再 close。

## 修好定义

archive 失败时用户看到错误；不出现“已归档”假成功；有重试路径；成功路径不变。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
