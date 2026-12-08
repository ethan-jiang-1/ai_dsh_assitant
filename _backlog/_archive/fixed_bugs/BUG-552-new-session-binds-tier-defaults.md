---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-552：新会话在 seat→session 绑定前绑定能力，使用档位默认而非席位声明

> 严重级别：P1（只读席位在新篇章获得 write/edit；sealed calc:false 仍拿到 calc）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- seat-lifecycle.ts:252-262/293 在 create+announce 之后才绑定；rotation.ts:262/314 同样。
- verify-tool.ts:90 bindAgent 在 agent/created 触发时 resolveEffectiveSeat；此时 sessionSeatId 为空。
- service.ts:565-585 fallback anonymousSeatForPreset 使用档位默认。

## 根因（读码确认）

创建会话期间先 announce 后绑定，能力解析落在匿名 fallback。

## 复现

1. 给 general 席位设置 fsMode read-only。
2. 点开启新篇章/首次唤醒。
3. 新会话的模型仍拿到 write/edit。

## 修复方案（选定）

创建前写入 seat→session 映射，或 bind 时按 preset 查已声明席位；测试覆盖首启/轮转/唤醒。

## 修好定义

新会话按席位 caps 绑定；不被档位默认覆盖；HMR/重启一致。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
