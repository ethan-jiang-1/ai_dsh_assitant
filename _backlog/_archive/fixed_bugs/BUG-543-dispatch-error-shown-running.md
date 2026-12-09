---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-543：status:error 的派发在事项交接轨显示「进行中 / Running」

> 严重级别：P1（失败被显示为进行中；同一派发在工具卡却显示“中断”）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- session-views.tsx:69-73 DISPATCH_BADGE 缺 error 键；:210 兜底为 ['"'"'ok'"'"','"'"'进行中'"'"','"'"'Running'"'"']。
- 宿主失败派发写 status:"error"（dispatch-coordinator.ts:1355-1356）。
- 同一事件在 matter-cards.tsx:406 显示「中断」。

## 根因（读码确认）

交接轨徽标表漏了 error 状态，落入默认 ok 分支。

## 复现

1. 触发一个会失败的 cabinet_ask（未知/停用专席）。
2. 打开事项「进展与成果 → 幕僚协作记录」。
3. 看到失败派发为「进行中」。

## 修复方案（选定）

DISPATCH_BADGE 增加 error（失败/中断）与收口动作；与工具卡状态一致。

## 修好定义

error 不再显示进行中；两面结论一致；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
