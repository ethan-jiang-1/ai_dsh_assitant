---
status: 排查中
severity: P1
opened: 2026-12-27
source: audit
classes: [M8, M2]
---

# BUG-1100：改主理人设定后，事项与分话题会话仍被旧提示快照冻结

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：排查中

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
