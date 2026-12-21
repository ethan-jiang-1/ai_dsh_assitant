---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-769：turn-intent 的席位权限判定只认 currentSessionId：轮转旧章会回退到主理人的 canDispatch/canConsult

> 严重级别：P2（`host/routes/workflow-routes.ts:144` 的 authority seat 查找不含 retiredSessionIds，旧章会话的 turn-intent 目标校验按主理人权限来（cabinet_ask 自身仍按真实席位执行，属指引级偏差））｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round3-r5-archive-neighbors.spec.ts` 4/4 绿（修前 4/4 红）· `tests/client/round3-r5-client-order.spec.ts` 4/4 绿（修前 4/4 红）· 相关 Round-2 suite 23/23 绿 ｜ 去向：none

## 抓法

读码审计：读 `host/routes/workflow-routes.ts:137-170` 的 delegateSeatId 校验与 authority 解析，对照 `resolveTargetSeat` 已把 retiredSessionIds 纳入。

## 现象与现场证据

- 读码 `host/routes/workflow-routes.ts:144` 附近：authority seat 只按 `currentSessionId === sid` 查找（`manifest.seats.find(s => s.currentSessionId === …)`），不含 `retiredSessionIds`。
- `host/ifc-hooks.ts:940-951` 的 `resolveTargetSeat` 已把 retiredSessionIds 纳入；说明轮转旧章应有席位身份。
- 结果：轮转后的旧章会话上调用 turn-intent 时 authority 回退到 primary（主理人）→ 目标校验按主理人的 canDispatch/canConsult 判，可能给出错误的允许/拒绝提示。

## 根因（读码确认）

- 与 BUG-714/726 的「retired chapter 必须仍归属原席」同一语义；turn-intent 的 authority 解析是漏网消费点。

## 复现

1. `rotateSeat('secretary')` 后取旧会话 id（retiredSessionIds 内）。
2. 看 `workflow-routes.ts:144` 的 authority seat 查找（`currentSessionId` only）→ 找不到 → 回退 primary。
3. 对照 `ifc-hooks.ts` 的 resolveTargetSeat 已含 retired。

## 修复方案（候选，未选定）

- 方案 A：authority 查找补 `|| (s.retiredSessionIds ?? []).includes(sid)`（代价：小）。
- 方案 B：统一用一个 `seatForSession(sid)` 助手，别在 route 里自己拼（代价：重构）。
- 方案 C：把 turn-intent 的 authority 校验直接委托给 `resolveEffectiveSeat`（代价：要看依赖）。

## 修好定义

- 值域：轮转后的 retired session 的 turn-intent authority 用原席（secretary，canDispatch:false → 403）；currentSessionId 路径不变；未知 session 仍回退 primary。`tests/host/round3-r5-archive-neighbors.spec.ts` 的 `it('BUG-769 turn-intent authority uses a retired chapter\'s own seat, not the primary seat')`。
- 表示：`sessionSeat` 查找补 `(s.retiredSessionIds ?? []).includes(sessionId)`，与 `resolveTargetSeat` 同源。
- 时序：rotate → old session → 同一权限判定。
- 相反证据：既有 turn-intent / 轮转测试（`round2-r1-archive-ownership` 7/7）继续绿。

## 修复落地（2026-12-21）

- 变更：`host/routes/workflow-routes.ts` 的 authority seat 查找纳入 retiredSessionIds。
- 回归：`tests/host/round3-r5-archive-neighbors.spec.ts` 的 BUG-769 it（修前红 → 修后绿）。
