---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M7, M9]
---

# BUG-1049：`onHumanMessage` 的唤醒熔断重置被在途 `runFlushSettlements` 覆盖——人类新消息后的下一次回传被误熔断

> 严重级别：P1（BUG-906 承诺「人类新消息重置 maxConsecutiveWakes 并 flush」；并发窗口里重置被旧值覆盖 → 刚说过话之后的下一批已完成派单被 `circuit_break` 抑制，`pendingSettlements` 留在队列里）｜发现：2026-12-25（Round-8 对抗审计 · r8-host-runtime）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
让 `resolveAgent` 停在闸门上（in-flight flush），期间调用 `onHumanMessage` 把 wakes 重置为 0，再放闸；看 counter 变回 3，且下一张回传的 flush 被熔断。

## 现象与现场证据
```
after flush entered, entered = true wakes = 2
after onHumanMessage reset, wakes = 0
after first flush resumed, wakes = 3
after second settlement flush, wakes = 3 pending left = 1
```

（`maxConsecutiveWakes=3`：第一张 done 回传 flush 先读到 wakes=2 → await；人类消息把 2 重置为 0；flush 恢复后写 2+1=3；下一张新回传的 flush 命中 `wakes >= 3` → `circuit_break`，`pendingSettlements` 仍剩 1 条。）

## 根因（读码确认）
`host/dispatch-coordinator.ts:713` 的 `const wakes = ...` 在 `await this.ctx.sessionController.resolveAgent(...)` 之前读取；`:802` 成功后 `this.consecutiveWakes.set(fromSessionId, wakes + 1)` 直接写。`onHumanMessage`（:233-238）在此期间同步把 counter 设为 0（并排入另一次 flush），随后被旧值 +1 覆盖。`settlementFlushQueues` 只做同会话串行，不阻止 `onHumanMessage` 在 await 窗口内运行。

## 复现
1. 准备一条 done 派单 + `pendingSettlements` 一条 + `consecutiveWakes=2`（max=3）。
2. 把 `sessionController.resolveAgent` 包一层 Promise 闸门后调用 `flushSettlements(chiefSid)`。
3. flush 进入 `resolveAgent` 后调用 `dispatches.onHumanMessage(chiefSid)`（等价于真人 user/message 事件）。
4. 放闸 → `await p1` → 观察 `consecutiveWakes` 变成 3。
5. 再放一条 done 回传 → flush 命中熔断，`pendingSettlements` 不消费。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `await resolveAgent` 之后、写回前重新读取 `const current = this.consecutiveWakes.get(fromSessionId) ?? 0`，只在没有被重置（current === wakes）时写 `wakes+1`，否则写 `current+1`（或引入 generation 计数）。代价：极小。
- 方案 B：把 `wakes` 的读/写和 await 一起放进 per-session 串行队列，`onHumanMessage` 的重置也排同一队列。代价：中；会推迟重置。
- 方案 C：把唤醒计数改成「自上次人类消息以来的 wake 次数」并在每次写前比对 `lastHumanEpoch`。代价：需新增 epoch 字段。

## 修好定义
- 值域：`resolveAgent` await 期间 `onHumanMessage` 把 wakes 2→0，flush 恢复后写 1（不是 3）；下一张 done 回传仍投递、pending 清空。`dispatch lifecycle invariants > does not let an in-flight settlement flush overwrite the human-message wake-counter reset` 覆盖。
- 表示：await 之后重新读取 `consecutiveWakes` 再 +1（或 generation 计数），不写回旧值。
- 时序：并发窗口里人类消息的归零不被在途 flush 覆盖；下一批回传不被误熔断。
- 相反证据：BUG-906 只保证 onHumanMessage 重置并 flush，未覆盖并发覆盖；无测试要求旧值写回。
- 升维：跨 await 的读改写必须重读/epoch，不能拿旧快照写回。
- L1重构：`runFlushSettlements` 写回前重读 wakes（或 epoch），与 `onHumanMessage` 的归零统一。
