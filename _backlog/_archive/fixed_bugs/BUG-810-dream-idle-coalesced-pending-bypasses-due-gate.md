---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-810：活跃 DREAM 运行期间到达的 auto `idle` 请求被合并为 `pendingRequest` 后，绕过 `evaluateDreamDue` 的指纹/24h 冷却直接再跑一轮

> 严重级别：P2（无增量信号时仍发起第二次 LLM 调用；违反 auto trigger 指纹未变必须 `fingerprint_unchanged` 的节流契约）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r5-*.spec.ts + tests/host/round4-r5-*.spec.ts 27/27 绿（修前 25 红） ｜ 去向：none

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

## 修好定义

- **值域**：活跃运行期间合并进来的 auto（`idle`/`startup`/`external`）pendingRequest 在活动 run 结束后必须重新过 `evaluateDreamDue`；指纹未变时丢弃 pending 并 `skipped`，不得再发 LLM。回归：`BUG-810 value: an idle request coalesced during an active run is re-evaluated and dropped (no second LLM call)`。
- **表示**：manual 排队（显式用户意图）与 auto pending 两种表示必须区分：manual pending 在活动 run 后仍执行，且后到的 idle 不得覆盖已排队的 manual；真正仍 due 的 auto pending 仍执行。回归：`BUG-810 representation: a queued manual request survives a coalesced idle and still runs after the active run`、`BUG-810 representation: an auto pendingRequest that is still due after re-evaluation runs`。
- **时序**：持久化的 idle pendingRequest（enqueue 残留）在下次 `requestDream('idle')` 时要按当前 lastDeepRunAt / lastSourceFingerprint 重评，返回 `fingerprint_unchanged` 并清掉 pending。回归：`BUG-810 timing: a persisted idle pendingRequest is re-evaluated against the due gate instead of short-circuiting it`。
- **相反证据**：`tests/core/dream-core.spec.ts` 的 `evaluates 7-day interval, 75% budget pressure, 24h auto cooldown, and manual bypass cleanly`、`tests/host/dream-coordinator-and-facade.spec.ts` 的 `recovers across all 8 crash breakpoints, skips LLM on staging resume, and runs 3-branch apply recovery` 与 `stays quiet on fresh Day-0 startup when under budget and < 7d old, while running on 75% budget pressure` 保持绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/host/dream-coordinator.ts` —— ① step 2 的短路条件从 `!due.due && state.pendingRequest === undefined` 改为 `!due.due && !pendingManual`；auto pending 未 due 时清掉 pendingRequest 后返回 `skipped`；② active 分支保留已排队的 manual pending（`trigger !== 'manual' && prev.pendingRequest?.trigger === 'manual'` 时不覆盖）；③ manual pending 仍走 `effectiveTrigger='manual'` 原有路径。
- 回归：`tests/host/round4-r5-dream-growth-host.spec.ts` 的 `BUG-810 value/representation ×2/timing` 4 条。修前红：value 红（LLM calls=2、多出 trigger idle 的第二 run）、manual 排队红（被 idle 覆盖后不再 manual）、persisted idle 红（直接起 run）；修后绿（27/27）。修前绿对照：`BUG-810 representation: an auto pendingRequest that is still due after re-evaluation runs`（未修时 pending 短路会跑，修后仍跑）。
- 相邻 suite：同 BUG-806 全量复跑（core 23/23、host 22/22、routes/brain 81/81、R3 27/27）。
