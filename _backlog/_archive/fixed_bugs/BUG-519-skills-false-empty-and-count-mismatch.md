---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-519：「打法库」加载中/失败/搜索无匹配都显示「暂无打法条目」，标题计数与列表不一致

> 严重级别：P1（断网时显示 0 条假空态；有搜索词时标题仍报总数；失败没有错误与重试）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 CDP：断网后点「打法库」，显示「打法库（0）」「暂无打法条目。」，errors: []，无 retry。
- 源码 memory-hub-panel.tsx：skills 初值 []，loadSkills 失败回调为空；空态分支 skills.filter(...).length === 0 同时覆盖 loading/error/no-match/真空；标题计数用 skills.length，不受 q 过滤。

## 根因（读码确认）

缺少 skillsLoad 状态机与搜索空态区分；失败被吞，计数与可见列表脱钩。

## 复现

1. 断网进入「打法库」；看到 0 / 暂无。
2. 恢复网络，输入不匹配的搜索词；标题仍显示总数，正文仍“暂无”。

## 修复方案（选定）

增加 idle/loading/ready/error/no-match 状态；失败显示错误+重试；标题计数随过滤更新或标注为总数。

## 修好定义

失败不显示 0 假空态；搜索无匹配有专用文案；计数与列表一致；ready 空态保留。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
