---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-533：切换交付失败时阅读器保留上一份文档的 facts/核验表/原文，只换标题

> 严重级别：P1（新文档标题下展示旧文档的机械复核与引用，属于 provenance/trust 谎言）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- reader-tab.tsx:98-102 的失败分支只替换 target，保留 prev.bundle/verificationRows/scriptLines/sourceLines。
- reader-model.ts:219-236 仍从旧 bundle 构建 facts/verifyRows。
- retry 使用 live.bundle?.primaryFile（旧文件名）请求新 dir，永远 404。

## 根因（读码确认）

交付级读取失败被当成“保留上次内容”的文件级失败处理；失败分支没有清空 bundle 与证据。

## 复现

1. 打开交付 A，等阅读器加载完成。
2. 点击已删除/不可读的交付 B。
3. 观察标题变为 B、红色错误条，但 facts/核验表/原文行号仍是 A。

## 修复方案（选定）

交付级失败时清空 bundle/verification/source/facts（或保留旧标题并标 stale），Retry 不带旧文件名重新请求 B；文件级失败才保留 bundle。

## 修好定义

失败后不显示上一份文档的证据；Retry 能恢复 B；文件级失败仍可重试。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
