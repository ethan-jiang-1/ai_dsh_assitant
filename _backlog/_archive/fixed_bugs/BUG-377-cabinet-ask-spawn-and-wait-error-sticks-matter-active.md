---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-377：`cabinet_ask` 派生失败与 `wait: true` 报错路径致专事 `matters.json` 永久卡死在 `active` 并残留幽灵 `linkedDispatchIds`

> 严重级别：P1（专事状态机永久卡死在「办理中」且残留失效派单 ID）｜发现：2026-12-05（Charter 2 源码审计 + `lib/roster.js` 真实复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：[`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L915-L925)、[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2850-L3192)
- 跑过：`node runtime/tmp/scratch/charter-2/repro.mjs`（`repro1`）
- 看到输出：
  - `cabinet_ask` 触发 `startActivation` 失败后返回 `status: 'error'`，但 `matters.json` 中专事仍为 `{ status: 'active', linkedDispatchIds: [ 'dsp-d1fcdd1f-5f1' ], activeDispatches: 0, allDispatches: 0 }`；
  - 随后显式运行 `reconcileActiveMatters()` 仍保持 `{ status: 'active', linkedDispatchIds: [ 'dsp-d1fcdd1f-5f1' ] }`，无交付目录时永久无法退出「办理中」。

## 根因（读码确认）
1. `cabinet_ask` 在调用 `subagents.startActivation(...)` 或 `waitForSessionTurn(...)` 前，即已在第 2850、2953、3346 行提前调用 `this.syncMatterFromDispatch(record)` 将专事翻为 `status: 'active'` 并把 `dispatchId` 写入 `matter.linkedDispatchIds`。
2. `startActivation(...)` 抛出异常进入 `catch`（第 3172–3192 行）时，只删掉了 `this.dispatches` 记录并回滚 `specialistChildren[to]`，既未剥离 `linkedDispatchIds` 中的失效 `dispatchId`，也未重算回退 `matter.status`。
3. 三条 `wait: true` 分支（第 2899–2904、3064–3076、3373–3377 行）在 `syncOutcome.status === 'error'` 时仅将派单标为 `'error'`，同样漏调 `this.syncMatterFromDispatch(...)`。
4. `reconcileActiveMatters()`（第 922 行）对无交付物的 `'active'` 专事故意保留 `current.status`，导致专事永久卡死在「办理中」。

## 复现
1. 在一个状态为 `'turned'` 且尚无交付物的专事会话中调用 `cabinet_ask`，令 `subagents.startActivation` 抛出异常（或 `wait: true` 返回 `status: 'error'`）。
2. 检查 `<cabinetHome>/shared/matters.json` 并调用 `reconcileActiveMatters()`。
3. 观察该专事仍维持 `status: 'active'` 且 `linkedDispatchIds` 保留已删除的 `dispatchId`。

## 修复方案（候选，未选定）
- 方案 A：将 `syncMatterFromDispatch(record)` 推迟到 `startActivation`/`sendMessage` 成功受理之后，在所有 `wait: true` 错误出口补调 `syncMatterFromDispatch(errRecord)`，并在 `startActivation` catch 回滚中剔除失败 `dispatchId` 并重算 `matter.status`。（代价：干净避免幽灵 ID 与状态污染；仅将 `active` 上墙时机延后几毫秒的派单握手耗时。）
- 方案 B：同时允许 `reconcileActiveMatters()` 在关联派单已全非 `queued`/`running`/`waiting_approval` 且 `!turnInFlight` 时，将无交付物的 `'active'` 专事自愈回退为 `'turned'`。（代价：能顺手修复历史损坏数据，但需确保 `pendingMatterTurnSids` 准确覆盖所有未完首轮对话。）

## 修好定义

- cabinet_ask 延后提交 syncMatterFromDispatch 至派单成功受理，失败与 wait:true 错误出口剥离幽灵 dispatchId 并回退专事状态。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 3）
- 关联验证套件：[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
