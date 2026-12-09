---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-605：审计流水的 kind/outcome 大量渲染原始英文枚举，untrusted/confidential 事件还被标成绿色成功

> 严重级别：P1（合规证据面：类型不可读，敏感标记被显示为成功）｜发现：2026-12-09（源码/计算证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- cabinet-panel.tsx:117 auditTone 只有 deny→danger、pending/frozen→warning，其余默认 success。
- :126-145 auditKindLabel/OutcomeLabel 只覆盖旧 fs/schedule/ifc/ask 词汇；真实 hard-deny/ifc-transfer/write-budget-ask/taint/approval-decided/untrusted-marked 未映射。
- types.ts:172-184 的 union 与 writer ifc-hooks.ts 的额外值未穷举。

## 根因（读码确认）

标签表按旧词汇写，tone 用正则兜底；未知枚举落入成功色。

## 复现

1. 打开审计流水。
2. 找到 write-budget-ask / taint / untrusted-marked 行。
3. 看到英文枚举，且 untrusted 行是绿色成功。

## 修复方案（选定）

建立覆盖 IfcAuditEntry union + writer 值的 zh/en 表与显式 tone 表；未知值显示“其他/Other”中性色；表驱动测试全枚举。

## 修好定义

- 卡面修复落地；对比度/枚举/状态/空态/刷新语义可验证。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/视觉负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
