---
status: 已修
severity: P0
opened: 2026-12-19
source: audit
---

# BUG-684：经主人审批放行的 cabinet_ask(to: external) 子代理继承父会话 confidentialRead，公网工具被永久硬拒

> 严重级别：P0（涉密主会话经审批外联调研的核心流程完全不可用）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S3 回归 5/5 绿 · 相关 host suite 56/57→修复 principalInitiated 回归后 57/57 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

读码审计：对照 `docs/contracts/security.md` 的跨席 Lite-IFC 审批合同与 `service.ts` 的 `buildHardGuardContext`，静态确认审批放行的绑定专席子代理仍经 `parentChainOf` 继承父会话 `confidentialRead`，被 `guard.ts` 硬拒公网工具。

## 现象与现场证据
- 读码检查 [service.ts](../../packages/dsh-smart-assistant/src/host/service.ts#L582-L620) 与 [service.ts](../../packages/dsh-smart-assistant/src/host/service.ts#L892-L910)：`buildHardGuardContext` 无条件执行 `sessionTaint: this.taint.effective(sid, this.parentChainOf(sid))`，未对 `getSubagentSeatBinding(sid) !== undefined` 的已审批专席子代理止步。
- 读码检查 [guard.ts](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L335-L343)：`confidentialRead` 为真时同步硬拒全部 `web_search`/`web_fetch`/浏览器工具。

## 根因（读码确认）
- `buildHardGuardContext` 未区分匿名普通子代理（须继承父污点防洗污）与经显式审批、按脱敏 brief 隔离启动的专席子代理（其设计仅在结算时将自身污点回传父会话）。

## 复现
1. 主席会话读取机密文件使 `confidentialRead = true`。
2. 调用 `cabinet_ask(to: externalSeat)` 并由主人批准该 Lite-IFC 派单。
3. 观察绑定 `cabinet-external` 的专席子代理首次调用 `web_search` 即被 `guard.ts:335` 以持有 `confidentialRead` 硬拒。

## 修复方案（候选，未选定）
- 方案 A：对 `getSubagentSeatBinding(sid) !== undefined` 的审批放行专席子代理，在 `buildHardGuardContext` 与 `ifc-hooks.ts` 仅计算其自身污点 `this.taint.effective(sid, [])`（保留结算回传）（代价：须确保未获批准的 `cabinet_ask` 绝不能绕过审批门建立绑定）。
- 方案 B：在 `SubagentSeatBinding` 增加 `sanitizedBoundary: true`（仅由经审批的 `cabinet_ask` 置位），`parentChainOf` 遇该边界停止向上继承 `confidentialRead`（代价：更细粒度、可审计，略增绑定数据结构）。

## 修好定义

1. 经审批的 cabinet_ask 外联专席子代理不再继承调用方的 confidentialRead 污点；首个 web_search/web_fetch 不再被硬拒。
2. 匿名子代理仍继承父污点（防洗污），派单结算仍回传污点给调用方（现有机制保持）。
3. 回归测试覆盖。

## 修复落地（2026-12-20）

- 变更：`src/host/service.ts` 新增 `effectiveSessionTaint(sessionId)`：`getSubagentSeatBinding(sid) !== undefined` 的已审批专席子代理不继承 parent chain 污点，匿名子代理仍继承；全 host 的 `taint.effective(sid, parentChainOf(sid))` 调用收口为该 helper（含 buildHardGuardContext）。
- 回归：`tests/host/round1-s3-taint.spec.ts` BUG-684：chief 标 confidentialRead 后绑定专席子代理 `effectiveSessionTaint.confidentialRead === false`、`buildHardGuardContext.sessionTaint.confidentialRead === false`，匿名子代理仍 true。
