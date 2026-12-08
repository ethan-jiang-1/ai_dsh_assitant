---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-541：cabinet_ask 等待超时/中断被工具卡渲染成「⚠ 待你确认」，点进去无事可批

> 严重级别：P1（超时不是审批；用户被引导去一个没有待办的面）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- matter-cards.tsx:402-414 的 ASK_FALLBACK_STATUS 把 awaiting_principal_in_advisor_session 一律映射 waiting_approval。
- 宿主 dispatch-coordinator.ts:822-824/1409-1435 用同一状态串表示 approval_asked、ask_user_question、wait_timeout_90s、caller_aborted。
- 只有 approval_asked/ask_user_question 才该叫待确认。

## 根因（读码确认）

客户端只看状态串，不解析 reason，把三种语义合并。

## 复现

1. 对专席发起 wait=true 的 cabinet_ask，让它在 90s 内不完成。
2. 观察工具卡显示「⚠ 待确认」。
3. 点前往确认，没有可操作项。

## 修复方案（选定）

解析 reason，超时/abort 显示「未在时限内回流」并提供重发/查看会话；只有审批/提问才显示待确认。

## 修好定义

超时不再伪装成审批；有重发/查看动作；审批路径不变。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
