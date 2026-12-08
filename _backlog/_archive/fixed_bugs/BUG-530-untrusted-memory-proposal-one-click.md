---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-530：未可信来源的记忆提案点击「确认记住」直接写入长期记忆，缺少冲突/进修已有的二次风险确认

> 严重级别：P1（外源内容未经核对就落 USER.md；冲突与进修提案都有 untrusted 门，记忆提案没有）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- memory-hub-panel.tsx:472 的「对」与 cards.tsx:610 的「确认记住」均直接 resolveMemoryProposal；renderProposalsCard 不显示 untrusted 标记。
- brain-routes.ts:124-125 的冲突路径要求 confirmUntrusted===true，但提案 confirm 分支 :208-235 无此门；api.ts:260 的 resolveMemoryProposal 也无法发送 ack。
- 结果：一次点击把不可信网页内容写入长期记忆，toast「已确认记住」。

## 根因（读码确认）

提案确认路径没有复用冲突的 untrusted 检查；客户端也没有展示来源风险。

## 复现

1. 让专席读取一个外部网页并调用 remember，生成 untrusted pending proposal。
2. 打开「记忆与成果 → 待确认的新记忆」，点「确认记住」。
3. 观察 USER.md 直接出现该外源句子，无二次确认。

## 修复方案（选定）

客户端在 proposal.untrustedContext 为 true 时展示「外源上下文 · 须二次核对」，并走 NRiskConfirm；服务端 confirm 分支要求显式 confirmUntrusted，缺失时 409。

## 修好定义

untrusted 提案一键无法落盘；确认后写入且带来源标记；普通提案仍一键确认。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
