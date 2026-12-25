---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M7, M8, M9]
---

# BUG-1031：`cleanupDispatchTracking` 把队列里的下一张派单直接升 running 并绑 active，下一回合是真人/例程消息时被写成「已完成」且真回复永久丢失

> 严重级别：P1（root-session fallback 下，旧派单收尾后无条件把第一条 queued 派单升 running；下一回合若是更早入队的真人/例程消息，D2 被写 done 且 `replyPreview` 是别人的答复，真回复到达时 `onConsultMessage` 只接受 queued→running 而丢弃）｜发现：2026-12-25（Round-8 对抗审计 · r8-host-runtime）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
构造「D1 running → 真人消息先入 next-turn 队列 → D2（`cabinet_ask wait:false`）后入队」；D1 `turn/end` 后观察 D2 状态、再模拟真人回合 `turn/end`。

## 现象与现场证据
`TMPDIR=$PWD/runtime/tmp/scratch/round8/r8-host-runtime pnpm exec tsx --tsconfig tsconfig.test.json runtime/tmp/scratch/round8/r8-host-runtime/probe-fifo-promotion-misattribution.ts` 输出：

```
after D1 turn/end: D1 = done | D2 = running | active = dsp-D2
after HUMAN turn/end: D2 status = done | D2 replyPreview = HUMAN TURN ANSWER
after D2 own consult message: D2 = done | active = undefined
```

## 根因（读码确认）
`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:337-351` 的 `cleanupDispatchTracking` 在旧派单收尾后无条件把 `dispatches` 里第一条 `toSessionId === clearedSid && status === 'queued'` 的记录置为 `running` 并 `activeDispatchBySession.set(clearedSid, rec.dispatchId)`。它不核对 DSH inbox 里下一条被 claim 的消息是不是这张派单的 `cabinet-consult`（DSH `inbox.claim('next-turn')` 只 claim 1 条，可能是更早排入的真人 `user`、例程 prompt 或另一张派单回传）。下一回合 `handleAsyncTurnEnd(sid)`（:587-596）只看 `activeDispatchBySession`，把那个回合的 assistant 文本写进 D2；之后 D2 真正的 `cabinet-consult` user/message 到达时，`onConsultMessage`（BUG-990 的修法：只允许 queued→running）看到 D2 已是 done 直接 return，真正的回复永远不会被消费。适用于测试明确支持的 root-session fallback 路径。

## 复现
1. `ctx.subagents.startActivation = undefined`（root-session fallback，测试已覆盖该形态）。
2. primary 对某专席 `cabinet_ask(wait:false)` 得 D1；投递 D1 的 `user/message`(cabinet-consult)+`turn/start`，D1=running。
3. 同一专席会话里更早排入一条真人消息（或例程 prompt / 派单回传），随后再 `cabinet_ask(wait:false)` 得 D2（queued）。
4. 结束 D1 的 turn → `handleAsyncTurnEnd` 收尾 D1 → `cleanupDispatchTracking` 把 D2 升为 running/active。
5. 下一回合实际是那条更早的消息（`user/message` source.kind='user'）→ `assistant/message` + `turn/end`。
6. 观察 D2：`status: done`，`replyPreview` 是真人回合的答复；随后 D2 自己的 consult 消息到达也不再生效。

## 修复方案（候选，未选定）
- 方案 A（推荐）：删除 `cleanupDispatchTracking` 里的「自动升档」。只由真正的 `onConsultMessage(sid, dispatchId)`（queued→running）来绑定 active；cleanup 只清旧映射。代价：极小，状态机单一入口；queued 派单在真正开跑前保持 queued，UI 语义更准。
- 方案 B：保留预升档，但记录「已提升的 dispatchId」，在 `user/message`(cabinet-consult) 到达时核对（不匹配就回退为 queued、清 active）；并在 `handleAsyncTurnEnd` 时确认本回合第一条 user/message 的 dispatchId。代价：更复杂，需要记住每个 turn 的归属。
- 方案 C：只在 DSH inbox 里确认下一张 next-turn 消息的 `source.kind==='cabinet-consult' && dispatchId 匹配` 后才升档（需接入 inbox 视图）。代价：依赖 vendor 内部状态，耦合较高。

## 修好定义
- 值域：D1 收尾后 D2 保持 queued，直到它自己的 `cabinet-consult` 消息到达才升 running；真人消息回合不再把 D2 写成 done/replyPreview。`dispatch lifecycle invariants > keeps a queued dispatch queued until its own consult message claims the turn` 覆盖。
- 表示：删除 `cleanupDispatchTracking` 的 queued→running 预升档；只由 `onConsultMessage`（queued→running）认领 active。
- 时序：队列顺序/并发：旧派单收尾后不会把下一张 queued 派单绑到别人的回合；真回复到达时可被消费。
- 相反证据：BUG-990 只限制终态复活；无测试要求 queued 在 cleanup 时预升。
- 升维：派单归属必须由真正的 consult 消息（带 dispatchId）决定，不能靠队列头猜测。
- L1重构：状态机单一入口：`onConsultMessage` 认领 queued→running；`cleanup` 只清旧映射。
