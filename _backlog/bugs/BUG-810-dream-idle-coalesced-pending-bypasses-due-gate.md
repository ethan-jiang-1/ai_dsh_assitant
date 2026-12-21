---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-810：活跃 DREAM 运行期间到达的 auto `idle` 请求被合并为 `pendingRequest` 后，绕过 `evaluateDreamDue` 的指纹/24h 冷却直接再跑一轮

> 严重级别：P2（无增量信号时仍发起第二次 LLM 调用；违反 auto trigger 指纹未变必须 `fingerprint_unchanged` 的节流契约）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

时序轴：run1 活跃时 `requestDream('idle')` 被写进 pendingRequest；run 结束后 `scheduleFollowUpIfPending()` 直接再起 run，未再评估 due。用 mock LLM 卡住 run1 复现。

```
pnpm exec tsx runtime/tmp/scratch/round4/growth-dream-memory/probe-coalesce.ts
```

## 现象与现场证据

```
r2 while active: {"queued":true,"reason":"coalesced_into_pending_request"}
after run1 state: {"lastDeepRunAt":"...","lastSourceFingerprint":"c32970915366","pendingRequest":"idle"}
LLM calls after follow-up timer: 2
runs: [ {trigger:'idle',status:'empty'}, {trigger:'manual',status:'empty'} ]
ms between run1.completedAt and run2.createdAt: 27
control idle after run2: {"skipped":true,"reason":"fingerprint_unchanged"}
```

- `host/dream-coordinator.ts:235-259` 的 active 分支把任何 trigger 写入 pendingRequest 而不评估 due；`:326` 的 `if (!due.due && state.pendingRequest === undefined)` 把 pendingRequest 当强制 due 覆盖；`:595-604` 的 scheduleFollowUpIfPending 重新 maybeScheduleDream。
- `core/dream/policy.ts:195-197`：auto trigger 指纹未变即 due:false；`:201-205` 24h 冷却。
- 相反证据：`policy.ts:168-174` docstring 写 auto trigger 需 fingerprint 变化并守 24h cooldown；无并发 coalesce 测试。

## 根因（读码确认）

- 合并路径不评估 due；存在 pendingRequest 即短路 due 判断，manual 与 auto 语义未区分。

## 复现

1. `createMiniDream({idleDebounceMs:10})`，`requestDream('manual',{force:true})` 等 LLM 进入。
2. run1 活跃时 `requestDream('idle')` → `{queued:true}`。
3. 放行 run1 → 等 follow-up timer → `llmCalls.length === 2`，多出 trigger:'idle'、status:'empty' 的 run（与 run1 相差 ~27ms）。

## 修复方案（候选，未选定）

- 方案 A：active 分支对 auto trigger 先 `evaluateDreamDue`，due=false 不写 pendingRequest（代价：manual 仍需排队，按 trigger 区分）。
- 方案 B：消费 pendingRequest 时重新评估——只有 manual 或 due.due 才继续（代价：需保「enqueue crash 的 manual 请求」不被误丢）。
