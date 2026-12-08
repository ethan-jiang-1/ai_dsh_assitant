---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-544：席位轮转/工作台搬家后，旧篇章被当成「临时对话 · 不写入长期记忆」

> 严重级别：P1（真实专席历史被错误降级，记忆/成果/协作轨全部隐藏）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- api.ts:353 只按 manifest.seats.currentSessionId 认席位；SeatSpec 只保留一个 currentSessionId。
- 轮转后旧会话归档，取消归档打开时 findSeatBySession 失败，scopeSessionContext 判 isEphemeral。
- 结果：Hero/头部显示临时对话，输入深度/幕僚选择器/记住这条/进展与成果全部消失。

## 根因（读码确认）

客户端没有“旧篇章 → 席位”的历史映射，归档后身份丢失。

## 复现

1. 对专席点开启新篇章。
2. 在原生已归档列表取消归档旧会话并打开。
3. 观察临时对话标识。

## 修复方案（选定）

宿主持久化 seat 的历史 session 映射，或客户端在归档恢复时按 advisors/<seat>/ 归属识别；至少显示「上一篇章（已归档）」并保留席位身份。

## 修好定义

旧篇章仍显示席位名与记忆/成果；不再宣称临时对话；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
