---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-769：turn-intent 的席位权限判定只认 currentSessionId：轮转旧章会回退到主理人的 canDispatch/canConsult

> 严重级别：P2（`host/routes/workflow-routes.ts:144` 的 authority seat 查找不含 retiredSessionIds，旧章会话的 turn-intent 目标校验按主理人权限来（cabinet_ask 自身仍按真实席位执行，属指引级偏差））｜发现：2026-12-21（Round-3 对抗审计）｜状态：排查中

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
