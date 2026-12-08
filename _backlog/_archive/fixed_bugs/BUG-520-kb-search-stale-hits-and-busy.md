---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-520：「资料库」试搜结果不随查询失效：旧命中挂在新关键词下，busy 时按试搜/回车静默无反应

> 严重级别：P1（用户改了关键词但没按回车，看到的是上一个词的结果；busy 时按钮可点却无反馈）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 memory-hub-panel.tsx:260-268：只有 runKbSearch 写 kbHits/kbMeta；kbQuery 改变没有清空 effect。
- runKbSearch 开头 if (!term || busy) return；试搜按钮没有 disabled/loading 状态。
- 实机：搜「财务」出现 3 条；把输入改成「法务」不回车，3 条旧命中与「命中 3 条」仍在。

## 根因（读码确认）

结果状态与查询输入脱钩；busy 被当成静默丢弃而不是禁用/提示。

## 复现

1. 资料库搜「财务」，出现命中。
2. 改成「法务」但不回车；列表仍是财务。
3. 在任一保存进行中点试搜；按钮无反应。

## 修复方案（选定）

查询变化时清空旧命中或标注查询词；busy 时禁用按钮并显示 loading；回车/按钮同一状态。

## 修好定义

旧命中不会挂在新词下；busy 有可见状态；搜索有 loading/空/错误区分。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
