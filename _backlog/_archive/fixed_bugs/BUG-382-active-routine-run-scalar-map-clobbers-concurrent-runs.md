---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-382：`activeRoutineRunBySession` 标量 Map 覆盖同席位并发/排队例程，致先发起例程永久卡在 `running`（及普通轮次误结案）

> 严重级别：P1（同席位连续/并发执行例程时前一条永久卡死在「执行中」，或普通对话结束误标例程已完成）｜发现：2026-12-05（Charter 2 源码审计 + `lib/roster.js` 真实复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：[`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L204)、[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L364-L375)、[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1805-L1825)
- 跑过：`node runtime/tmp/scratch/charter-2/repro56.mjs`（`repro6`）
- 看到输出：
  - 连续向同一席位派发 `routine-a` 与 `routine-b` 并等待两轮均结束 `turn/end` 后：
    `routine-a` 仍停留在 `{ lastStatus: 'running', lastSummary: '手动试跑（本来触发方式：手动触发） · 已派发至 私人主理人（执行中）' }`，仅 `routine-b` 变为 `'ok'`。

## 根因（读码确认）
`activeRoutineRunBySession`（`roster-bridge.ts:204`）是一个仅存单值的 `Map<string, string>`（`sessionId -> routineId`）。`runRoutineNow()` 在第 1805 行无条件覆盖 `this.activeRoutineRunBySession.set(targetSid, routine.id)` 并落盘 `lastStatus: 'running'`，随后通过 `resolved.agent.followup(...)` 入队。当同一席位连续触发两条例程时，第二条直接覆盖第一条映射，导致第一条永无机会被 `turn/end` 结案；同样地，若席位当时正在跑普通用户对话，普通轮次的 `turn/end`（第 364 行）也会提前消费并误把排队中的例程标为「已完成」。

## 复现
1. 向同一席位（如主理人 `chief`）连续触发两条不同的例程 `routine-a` 与 `routine-b`。
2. 等待该席位两轮 `followup` 执行完毕并触发两次 `turn/end`。
3. 读取 `<cabinetHome>/shared/routines.json`，观察 `routine-a` 永久停留在 `lastStatus: 'running'`。

## 修复方案（候选，未选定）
- 方案 A：为 `runRoutineNow` 的 `followup` 消息附带可识别来源/runId（或按 `sessionId` 维护 FIFO 队列并结合 `user/message` 归因），确保 `turn/end` 只结算实际对应那条例程。（代价：能精准应对多例程排队与普通对话穿插，需少量扩展轮次归因跟踪。）
- 方案 B：若目标席位已有例程正在排队/运行（`activeRoutineRunBySession.has(targetSid)`）则返回 409 拒绝并发重复入队，并在启动时清理残留的 `'running'` 态。（代价：实现简单，但若席位恰在执行普通用户对话时仍需轮次归因才不会早结。）

## 修好定义

- RosterBridge 将活动例程改为按会话队列 + [Routine: <title>] 首条消息前缀精确配对结算，避免并发或普通对话串台。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 3）
- 关联验证套件：[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
