---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-840：`scheduleMatchesSpec` 从不比较 `timeZone`：routine 的时区变更被静默忽略，旧时区继续触发

> 严重级别：P2（routine 的 schedule.timeZone 改了但既有 native schedule 的 timeZone 仍是旧值，syncRoutineSchedules 认为匹配不重建；daily/weekly/cron 都受影响）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

表示轴：`routine-coordinator.ts:158-188` 的 scheduleMatchesSpec 比较 prompt/kind/time/weekdays/expression，没有 timeZone；用 fake ScheduleService 改时区。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-schedule-timezone.ts
```

## 现象与现场证据

```
CASE timezone-change Asia/Shanghai -> America/New_York: calls=[] rowTimeZone=Asia/Shanghai rowTime=09:00:00
CASE weekly-timezone-change: calls=[] rowTimeZone=Asia/Shanghai
CASE cron-timezone-change: calls=[] rowTimeZone=Asia/Shanghai
```

- `host/routine-coordinator.ts:158-188` 没有 timeZone 比较；`core/roster/routines.ts:170-205` 的 toRoutineSchedulePayload 会传 timeZone；vendor Daily/Weekly/Cron ScheduleRecord 有 timeZone。
- 相反证据：无 timeZone 变更测试。

## 根因（读码确认）

- 匹配器漏比较 timeZone 字段；旧 schedule 被当作「已匹配」保留。

## 复现

1. `probe-schedule-timezone.ts` → 只改 timeZone 时 calls=[]、row 仍旧时区。
2. 对照只改 time 会 edit/delete+create。

## 修复方案（候选，未选定）

- 方案 A：scheduleMatchesSpec 补 timeZone 比较（并同步 payload 的 timeZone 默认值）（代价：小）。
- 方案 B：把 schedule 的规范化序列化做整体比较（代价：需定义默认值归一）。
