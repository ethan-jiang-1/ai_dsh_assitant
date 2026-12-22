---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-859：`09:00:00.5` 这类小数秒 routine time 被 DSH 存成 `.500`：matcher 只剥 `.000` → 每次 sync 删除重建

> 严重级别：P2（`VALID_TIME_RE` 接受 1–3 位小数秒，DSH 统一补成 3 位；matcher 只 `replace('.000','')` → 永远不等 → scheduleId 每次 sync 换）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s4-routine-time.spec.ts + tests/host/round5-s4-routine-canonical.spec.ts 10/10 绿（修前 7 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 表示变体差分：声明 `09:00:00.5` / `.50` / `.500`，经 DSH 归一后喂 `routineScheduleMatchesSpec`；再跑 host-level sync 看 scheduleId 是否变。

```
node --import tsx/esm runtime/tmp/scratch/round5/roster/probe-routine-time-fraction.ts
node --import tsx/esm runtime/tmp/scratch/round5/roster/probe-routine-time-sync-churn.ts
```

## 现象与现场证据

```
{"declared":"09:00:00.5","payloadTime":"09:00:00.5","dshStoredTime":"09:00:00.500","matcherSaysMatches":false}
{"declared":"09:00:00.50","payloadTime":"09:00:00.50","dshStoredTime":"09:00:00.500","matcherSaysMatches":false}
{"declared":"09:00:00.500",... "matcherSaysMatches":true}
{"createdScheduleId":"schedule-57b5…","scheduleIdsAfterEachSync":["schedule-57b5…","schedule-7d95…","schedule-91ed…"]}
CHURN=YES
```

- 源码：`packages/dsh-smart-assistant/src/core/roster/routines.ts:206` 的 `norm` 只 `t.replace(/\.000$/u, '')` 再 `normalizeClockTime`；`VALID_TIME_RE`（`:36`）允许 1–3 位小数。DSH 存 `HH:mm:ss.SSS`（`vendor/dsh/.../domain.ts:1022-1025`）。
- 合同：`docs/testing.md:114` 表示轴；`tests/core/knowledge-and-policy-invariants.spec.ts:564` 已钉住 matcher 应对时钟时间拼写归一。

## 根因（读码确认）

matcher 的时钟时间归一化只处理「无小数 / `.000`」两种，没有把 1–2 位小数补齐到 3 位；`.5` 与 `.500` 语义相同却字面不等，触发 delete+create。

## 复现

1. `createRoutine({trigger:'schedule', enabled:true, schedule:{kind:'daily', time:'09:00:00.5', timeZone:'UTC'}})`（`parseRoutineSpec` 接受）。
2. 调 `roster.syncRoutineSchedules()` 两次。
3. 每次 sync 都因 `09:00:00.500 !== 09:00:00.5` 删除重建，scheduleId 每次变。

## 修复方案（候选，未选定）

- 方案 A：把两边解析成「当日毫秒数」再比（数值语义），并在 create 时把 routine time 归一成 DSH 的 `HH:mm:ss.SSS`。代价：触碰 `parseRoutineSpec` 的表示值，`HH:mm` 兼容要保留。
- 方案 B：matcher 里把小数位 padEnd 到 3 位再比。代价：局部修，仍需处理其他等价写法。
- 方案 C：id 已匹配时用 row.time 写回 routine spec。代价：同 BUG-858 方案 B。

## 修好定义

- 值域：`09:00:00.5` / `.50` / `.500` 与 DSH 存的 `.500` 同判匹配（不再删建）。`it('BUG-859 值域: 小数秒补零同判')`
- 表示：`HH:mm`、`HH:mm:ss`、`HH:mm:ss.000`、`.5`、`.50`、`.500` 全同判；`.001` 与 `.000` 不同。`it('BUG-859 表示: 时钟时间各写法同判')`
- 时序：create routine `09:00:00.5` → sync ×2 → scheduleId 不变。`it('BUG-859 时序: 小数秒 routine sync 不删建')`
- 相反证据：既有不变量测试 `09:00:00.000` / `09:00` 仍真；不改旧断言。
