---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-830：并发 `POST /api/cabinet.inbox` dispatch 同一 arrival：两次请求都在 await 前通过 `status==='new'` 检查，重复派发同一 routine（followups=2）

> 严重级别：P2（重复唤醒专席/重复执行例行；无锁、无 in-flight 标记）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

并发对拍：`Promise.all` 两次 POST inbox dispatch 同一 arrival，读 followups。

```
cd runtime/tmp/scratch/round4/routes && pnpm exec tsx probe-inbox-race.ts
```

## 现象与现场证据

```
r1 200 ... r2 200 ...
followups sess-2 2
arrivals after [] ; all arrivals 0
```

- `host/routes/workflow-routes.ts:47-49` 读 arrival.status==='new'；`:52-63` 在 await runRoutineNow 之后才 markInboxArrivalDispatched；`:77-99` 的 primary 路径同理（await ensureSeatSession/resolveAgent 之后才 mark）。
- 默认 pack 的 inbox routine 被跑两次（无 routine 时 primary 分支同样 race）。
- 相反证据：inbox-watcher.spec 与 cabinet-routes 的 inbox 测试都是顺序单请求；route-invariants 的并发矩阵只覆盖 file/seat/matter。

## 根因（读码确认）

- check-then-await-then-act：两个请求都先读 new，await 让出事件循环，第二个仍看到 new → 两次派发；markDispatched 在 await 之后。

## 复现

1. `mkdir -p <deskDir>/inbox && echo hello > <deskDir>/inbox/note-race.txt; roster.scanInboxNow()`。
2. `await Promise.all([call('/api/cabinet.inbox','POST',{id:arrival.id,action:'dispatch'}), call(same)])`。
3. 两次均 200，`h.followupsBySession.get('sess-2').length === 2`。

## 修复方案（候选，未选定）

- 方案 A：第一次 await 之前同步占位（in-flight Set / 状态先置 dispatching），失败回滚，后到请求 409（代价：新增状态/回滚）。
- 方案 B：整个 dispatch 体放进 withBrainWriteLock（或按 arrival id 的锁）串行化，进锁后重读 status（代价：锁内耗时）。
- 方案 C：await 后 double-check（代价：副作用已发生，无效）。
