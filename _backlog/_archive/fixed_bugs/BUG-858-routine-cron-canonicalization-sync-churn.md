---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-858：DSH 规范化 cron 表达式后 `routineScheduleMatchesSpec` 原样字符串比较：每次 sync 都删除重建日程

> 严重级别：P2（`0 9 * * 1,3,5` 被 DSH 存成 `0 9 * * 1-5/2` 后 matcher 永判 false → 每次 sync delete+create，scheduleId 每次换、投递史与 next scheduledAt 重置）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s4-routine-time.spec.ts + tests/host/round5-s4-routine-canonical.spec.ts 10/10 绿（修前 7 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 表示变体差分：`parseRoutineSpec` 接受、`toRoutineSchedulePayload` 发出、DSH `canonicalizeCronExpression` 归一后，把真实 stored row 喂 `routineScheduleMatchesSpec`；再跑真实 host harness 连续 sync 看 scheduleId 是否变。

```
node --import tsx/esm runtime/tmp/scratch/round5/roster/probe-routine-cron-normalization.ts
node --import tsx/esm runtime/tmp/scratch/round5/roster/probe-routine-cron-sync-churn.ts
```

## 现象与现场证据

```
{"declared":"0 9 * * 1,3,5","dshStoredExpression":"0 9 * * 1-5/2","matcherSaysMatches":false}
{"declared":"0 09 * * *","dshStoredExpression":"0 9 * * *","matcherSaysMatches":false}
{"declared":"00 09 * * 1-5","dshStoredExpression":"0 9 * * 1-5","matcherSaysMatches":false}
{"createdScheduleId":"schedule-829b…","scheduleIdsAfterEachSync":["schedule-829b…","schedule-4d5c…","schedule-0247…"],"liveRowCountsAfterEachSync":[1,1]}
CHURN=YES
```

- 源码：`packages/dsh-smart-assistant/src/core/roster/routines.ts:217` 的 matcher `expression` 直接 `row.expression === sched.expression`；DSH `canonicalizeCronExpression`（`vendor/dsh/packages/schedule/schedule/src/domain.ts:1128`）在创建时改写表达式。`host/routine-coordinator.ts:356-380` 的 matched-but-mismatch 分支走 delete+create。
- 合同：`docs/testing.md:119`「多写法比对一律『单遍解析归一化 → 语义比对』而非正向拼字符串变体」；`:114` 表示轴；既有不变量测试标题（`tests/core/knowledge-and-policy-invariants.spec.ts:557`）承诺「包括 normalization 与 IANA zone aliases」。

## 根因（读码确认）

routine 侧不做 cron 规范化，也不使用 DSH 的 canonicalize 结果；只要声明写法与 DSH 存储写法不同，matcher 永远 false，sync 就删掉再建，scheduleId 与投递状态全丢。

## 复现

1. `createRoutine({trigger:'schedule', enabled:true, schedule:{kind:'cron', expression:'0 9 * * 1,3,5', timeZone:'UTC'}})`（或 `POST /api/cabinet.routine action=create`）。
2. 记下 `routine.scheduleId`；调 `roster.syncRoutineSchedules()` 两次。
3. 每次 sync 后 `scheduleId` 都换（实测 3 个不同 id），投递史/下次触发被重置。

## 修复方案（候选，未选定）

- 方案 A：parse/create 时就存 `canonicalizeCronExpression(expr)`（DSH 拒绝即拒），matcher 比较规范化后的两边；core 不能 import DSH，需本地纯函数或在 host 做。代价：core 边界处理。
- 方案 B：sync 中 id 已匹配但表达式不等时，把 routine 的 expression 写回 DSH 存储写法并 persist（dirty），不删建。代价：声明式 spec 被改成 DSH 拼写。
- 方案 C：只在 matcher 里列已知 canonical 形式（去前导零、折叠范围）——脆弱，不推荐。

## 修好定义

- 值域：`0 9 * * 1,3,5` / `0 09 * * *` / `00 09 * * 1-5` 等被 DSH canonicalize 的 cron 声明仍与存储行匹配，不再 delete+create。`it('BUG-858 值域: canonical cron 表达式稳定匹配')`
- 表示：创建时存 DSH canonical expression（`0 9 * * 1,3,5` → `0 9 * * 1-5/2`），matcher 用 canonical 两边同判。`it('BUG-858 表示: 声明写法被规范化为 DSH canonical')`
- 时序：create → sync → sync：scheduleId 不变、原生 row 数保持 1。`it('BUG-858 时序: 连续 sync scheduleId 不变')`
- 相反证据：`docs/testing.md:119` 的 parse-normalize 纪律；既有 matcher 不变量（`0 9 * * 1-5`）不改。
