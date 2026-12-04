---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-372：`resolveLazyParent()` 将专事 `originSessionId` 当父会话，致单专事机密/外源污点反染主场与全部兄弟专事

> 严重级别：P1（破坏单事项污点隔离契约，跨专事与主场串染）｜发现：2026-12-05（Charter 1 源码审计 + 真实宿主 `tsx` 复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/host/service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts#L324-L371)
  - [`packages/dsh-smart-assistant/src/host/ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L453-L510)
  - [`packages/dsh-smart-assistant/src/host/verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L494-L507)
- 跑过：`TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/scratch/charter-1/repro-bugs.ts`
- 看到输出：
  - Matter A 读取 `shared/confidential/payroll.txt` 后，不仅主场 `sess-test-0001` 的 `confidentialRead` 变为 `true`（`confidentialSources` 含 `subagent:.../payroll.txt`），完全独立创建的干净 Matter B 也被联动污染；
  - 随后 Matter B 向外联席 `research` 发起纯公网检索 `cabinet_ask`，被误拦为 `decision.kind = ask`（`Lite-IFC downward transfer (confidentialRead)`）；
  - Matter A 调用 `session_recall` 命中含污点记录后，同样将污染反传给主场与兄弟 Matter C（且 `verify-tool.ts:496,504` 漏检 `getSubagentSeatBinding()`，连带让未结案子代理的 `session_recall` 直接反染专事与主场）。

## 根因（读码确认）
1. `service.ts:346-350` 在 `resolveLazyParent(sessionId)` 中将独立专事根会话（`matterBySid`）的 `matterBySid.originSessionId`（主场会话 ID）直接当作 `sessionParent` 返回，导致 `parentChainOf(matterA)` 返回 `[lobbySid]`。
2. 独立专事会话不在 `subagentSeatBindings` 内，`ifc-hooks.ts:453-456` 的 `taintAncestors` 因此沿 `parentChainOf(matterA)` 向上把主场 `lobbySid` 一起打标。
3. 其他与 Matter A 无关的兄弟专事 Matter B/C 在 `ifc-hooks.ts:231`、`brain-hooks.ts:243,467`、`cabinet-routes.ts:1338` 均通过 `host.taint.effective(sid, host.parentChainOf(sid))` 实时继承 `lobbySid` 的污点，造成单专事污点向主场与所有兄弟专事横向串染。
4. `verify-tool.ts:494-507` 的 `session_recall` 向上传播污点时未复用 `getSubagentSeatBinding(sid) === undefined` 守卫。

## 复现
1. 从干净主场开立两个互相独立的专事 Matter A 与 Matter B。
2. 在 Matter A 中读取 `shared/confidential/payroll.txt` 或用 `session_recall` 召回含外源/机密污点的历史会话。
3. 检查主场与 Matter B 的 `host.taint.effective(...)`，或在 Matter B 调用 `cabinet_ask` 派单至 `cabinet-external` 专席，观察到 Matter B 已被污染并触发误拦截。

## 修复方案（候选，未选定）
- 方案 A：从 `resolveLazyParent()`（`service.ts:346-350`）移除 `matterBySid.originSessionId` 链（专事在创建/复用时已通过 `applyMatterContextAndOriginTaint` 一次性继承发起方初始污点），并在 `session_recall`（`verify-tool.ts:496,504`）补齐 `host.getSubagentSeatBinding(sid) === undefined` 守卫。（代价：彻底恢复专事间与专事→主场的隔离；需确认无其他调用方依赖 `rootSessionIdOf(matterSid)` 回到主场，经查 `service.ts` 已优先查 `getMatterBySessionId`。）
- 方案 B：将 `resolveLazyParent` 拆为严格子代理父链 `subagentParentChainOf()`（仅含真实 `parentSession` 与 `subagentSeatBindings`）与溯源链 `originChainOf()`，IFC 污点读写一律只走 `subagentParentChainOf()`。（代价：略多一个查询方法，可保留诊断用途的溯源查询。）

## 修好定义

- resolveLazyParent 不把专事 originSessionId 当父级血缘，且 session_recall 禁止放行无子代理席位绑定的跨会话召回。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 2）
- 关联验证套件：[ifc-taint-hardening.spec.ts](../../../tests/host/ifc-taint-hardening.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
