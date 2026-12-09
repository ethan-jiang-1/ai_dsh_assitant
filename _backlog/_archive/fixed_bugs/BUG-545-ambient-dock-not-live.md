---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-545：唯一告警面 ambient dock 不是 live region，新待办/待确认不播报

> 严重级别：P1（读屏用户完全不知道后台回流/新告警；错误 pill 才有 role=alert）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- ambient-dock.tsx:127-128 容器只有 className/data-*；:93-103 五类 pill 都是无 aria 的 span。
- 只有 :129-141 的 error pill 有 role=alert。

## 根因（读码确认）

非错误告警面没有 live 语义，也没有可访问名称上下文。

## 复现

1. 停在输入框，让专席回流/产生记忆提案。
2. 观察 dock 静默插入 pill；读屏无播报。

## 修复方案（选定）

容器 role=status aria-live=polite（错误保持 alert）；pill 文本包含被批对象；可聚焦动作有上下文名称。

## 修好定义

新告警被读屏播报；错误仍 alert；动作可理解。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
