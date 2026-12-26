---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M8, M2]
---

# BUG-1100：改主理人设定后，事项与分话题会话仍被旧提示快照冻结

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

## 抓法
- 静态审计（2026-12-27）：读 `docs/contracts/product.md`（席位声明、SOUL/角色设定）、`service.ts` / `brain-hooks.ts` 的提示快照与席位失效路径；对照 `resolveEffectiveSeat` 与 `refreshSeatSnapshot`。

## 最早可拦截层
- 层：host 行为 spec（现有 `tests/host/` prompt 快照/seat 编辑类测试）。在真 harness 里开一条 matter/primary-topic 会话，让 prompt assemble 一次，改主理人 SOUL 或角色设定，再 assemble 该会话，断言新 charter 出现。纯 `refreshSeatSnapshot` 单测看不见「哪些 sid 被冻结」。

## 现象与现场证据
- `service.ts:1569-1572`（`refreshSeatSnapshot`）清理 `frozenSnapshots` 时只看 `this.sessionSeatId.get(sid) ?? this.subagentSeatBindings.get(sid)?.seatId === seatId`。
- `service.ts:772-800` `resolveEffectiveSeat` 对**事项会话**返回主理人、对 `primary-topic` 也返回主理人；但全文 `bindSeatSession` 只在 `seat-lifecycle.ts` 的席位会话上调用（没有 matter/topic 的绑定）。
- `brain-hooks.ts:826-843` 对所有（非普通 subagent）会话 `getOrFreezeSnapshot(sid, buildFrozenPromptSnapshot({ seat }))` 冻结，包含事项/分话题。于是改主理人 SOUL/角色设定只清主理人本席会话的快照，matter 会话继续拿旧快照。
- 后果：在事项/分话题里问下一轮，注入的仍是旧 charter（到期快照即冻结），直到会话 dispose/compaction。

## 根因（读码确认 / 假设）
`refreshSeatSnapshot` 按 `sessionSeatId`/subagent 绑定过滤清理；但 matter 与 primary-topic 会话经 `resolveEffectiveSeat` 解析到主理人，却从未被 `bindSeatSession` 绑定 → 它们的 `frozenSnapshots` 不被删。

## 复现
1. 主理人开一个活跃事项（matter）或分话题，发一步让 prompt assemble（任何一轮即可）。
2. 「我的幕僚 → 高级设置 → 角色设定」改主理人 SOUL.md（或改角色简介）并保存。
3. 回到该事项会话再发一轮：仍注入旧 SOUL/角色 charter；主理人本席会话却是新的。
4. 期望：席位设定编辑后所有解析到该席的会话（含 matter/primary-topic）下一轮都用新 charter。

## 修复方案（候选，未选定）
- 方案 A：`refreshSeatSnapshot(seatId)` 不靠 `sessionSeatId` 猜；对在 `frozenSnapshots` 里的每个活会话调用 `resolveEffectiveSeat(agent)`/查 `getMatterBySessionId`+`primaryTopicSessionIds`，若解析到该席位就删快照。代价：O(live sessions)。
- 方案 B：在 matter 创建/primary-topic 晋升时也 `bindSeatSession(primaryId, sid, …)`。代价：要防 `sessionSeatId` 被当成「席位根会话」用于别处（如 retired 语义）。

## 修好定义
- 值域：`seatId` 已知 / 未知、会话为 bound-seat / subagent / matter / primary-topic / 无冻结快照：未知 seatId 不清任何快照；matter 与 primary-topic 解析到被改席位时清；其它席位与 ephemeral 快照保留。
- 表示：快照归属以冻结时 `resolveEffectiveSeat(agent).id` 的 seatId 为唯一键，不再从 `sessionSeatId` / `subagentSeatBindings` 二次推断；matter、primary-topic、retired、subagent 同一席位同判。
- 时序：先 assemble 冻结旧 charter → 改主理人 SOUL / `roleSummary`（`refreshSeatSnapshot(primaryId)`）→ 下一轮 assemble 必须重建新 charter；未改席位的会话保持同一冻结字符串（prompt cache 不丢）。
- 相反证据：`tests/host/cabinet-host-and-roster.spec.ts` 的 frozen B8 prompt 字节相同测试（memory-only 变更不清非空会话）合同赢，保留；`refreshSeatSnapshot` 无 seatId 的语义不变；新增 `tests/host/cabinet-host-and-roster.spec.ts :: editing the primary charter invalidates frozen snapshots for matter and primary-topic sessions (BUG-1100)`。
- 升维：失效路径不再复制 session→seat 解析规则（M8 漂移源）；冻结时记录归属 seatId 并据此精确失效，所有会话角色走同一机制。
- L1重构：`getOrFreezeSnapshot(sessionId, seatId, build)` 记录 `frozenSnapshotSeats`，`refreshSeatSnapshot` 按该单一归属键清理；删除 `sessionSeatId` / `subagentSeatBindings` 的重复推断。

## 修复关联
- 改动：`src/host/service.ts` 为每个冻结快照记录归属 seatId（`frozenSnapshotSeats`），`refreshSeatSnapshot` 按该键精确失效；`src/host/brain-hooks.ts` 冻结时传入 `seat.id`。
- 红：`pnpm exec tsx checks/test/run.ts tests/host/cabinet-host-and-roster.spec.ts` → 新增用例失败（改主理人 roleSummary 后 matter / primary-topic 仍返回旧 charter）。
- 绿：同命令 → 18 passed，含 `editing the primary charter invalidates frozen snapshots for matter and primary-topic sessions (BUG-1100)`（含 SOUL 保存路由、无关席位与 ephemeral 快照字节不变）。
- 兄弟面：全仓仅 `brain-hooks.ts` 调用 `getOrFreezeSnapshot`；`service.ts` 内所有 `frozenSnapshots` 增删都经 `dropFrozenSnapshot` 配对清理。
