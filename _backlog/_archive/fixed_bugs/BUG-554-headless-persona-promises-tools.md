---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-554：headless 人格声称可委托财务核算/创建日程，但 headless 组合没有 cabinet_ask/cabinet_calc/schedule

> 严重级别：P1（headless 用户得到“已安排/已派单”的假承诺）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- headless.patch.yml:11-12 禁用 cabinet-roster（cabinet_ask 唯一注册者）；:16-23 复制 general persona。
- capabilities.ts:216-220 general 默认 calc=false；headless 平面没有 tool-schedule。
- 模型仍被提示“等待 cabinet_calc/安排日程”。

## 根因（读码确认）

headless overlay 复制了 web/general 的人格文本，没有同步裁剪工具承诺。

## 复现

1. 用 dev-task/headless 说“让财务算一下/明天提醒我”。
2. 观察回复声称已派单/已安排，但没有专席/日程。

## 修复方案（选定）

headless 使用独立人格（明确只能处理 root 平面能力），或挂载对应工具行；提示里只列真实工具。

## 修好定义

headless 不再承诺不可用工具；用户得到诚实回复；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
