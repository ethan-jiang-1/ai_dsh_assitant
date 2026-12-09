---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-599：冲突提案确认后实际未写入、提案被 dismissed，但所有表面 toast「已记住 / Saved」

> 严重级别：P1（持久化假成功：用户以为规矩记住了，实际没写）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- brain-routes.ts:211-233 冲突时 enqueue conflict、status=dismissed、不写文件，返回 ok:true, conflictQueued:true。
- api.ts:262 声明 conflictQueued，但全仓没有消费者。
- memory-hub-panel.tsx:653/498/1046、session-views.tsx:390、ambient-dock.tsx:186-200 都无条件报成功。

## 根因（读码确认）

服务端用 ok:true 表示“已冻结为冲突”，客户端把 ok 当“已写入”。

## 复现

1. 创建一条与现有规矩冲突的 pending 记忆提案。
2. 点确认记住。
3. 看到「已记住」；USER.md 未变；冲突卡另处出现。

## 修复方案（选定）

resolveMemoryProposal 返回 conflictQueued 并由所有调用点消费：冲突时 toast「已冻结为冲突，尚未写入」+ 前往裁决，不报成功。

## 修好定义

- 卡面修复落地；写操作有真实成功/失败/排队语义，读操作不假空。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
