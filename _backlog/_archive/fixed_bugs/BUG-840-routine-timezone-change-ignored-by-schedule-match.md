---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-840：`scheduleMatchesSpec` 从不比较 `timeZone`：routine 的时区变更被静默忽略，旧时区继续触发

> 严重级别：P2（routine 的 schedule.timeZone 改了但既有 native schedule 的 timeZone 仍是旧值，syncRoutineSchedules 认为匹配不重建；daily/weekly/cron 都受影响）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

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

## 修好定义

> 回归落点：`tests/host/round4-r8-routine-coordinator.spec.ts`

- **值域**：daily / weekly / cron 的 `timeZone` 从 Asia/Shanghai 改 America/New_York；timeZone 缺省按 Asia/Shanghai；同一时区别名（US/Eastern ↔ America/New_York）。`it('BUG-840 schedule timeZone changes rebuild the native schedule for daily/weekly/cron')` 覆盖三类与别名不重建。
- **表示**：比较前把 row.timeZone 与 `sched.timeZone ?? 'Asia/Shanghai'` 经 `Intl.DateTimeFormat().resolvedOptions().timeZone` 归一；等价别名视为匹配。同测试断言别名变更不重建（scheduleId 不变）。
- **时序**：改 routines.json timeZone → 下一次 sync 删除旧 row 并按新时区重建、写回新 scheduleId；之后再次 sync 稳定。同测试。
- **相反证据**：`tests/host/cabinet-routes.spec.ts` 的 `BUG-379/380/381 ...`（HH:mm 归一与 create payload）；`tests/host/skill-and-form-schema-parity.spec.ts` 的真 ScheduleService 校验。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/routine-coordinator.ts` — `scheduleMatchesSpec` 补 `row.timeZone` 与 `sched.timeZone ?? 'Asia/Shanghai'` 比较；`sameTimeZone` 用 `Intl.DateTimeFormat(...).resolvedOptions().timeZone` 归一 IANA 别名（`US/Eastern` ≡ `America/New_York`，避免每次 sync 重建）。
- **回归**：`tests/host/round4-r8-routine-coordinator.spec.ts` → `BUG-840 schedule timeZone changes rebuild the native schedule for daily/weekly/cron`。修前红：`rtn-tz-daily: expected 'schedule-…' not to be 'schedule-…'`（`pre-fix-red-clean.log`）；修后绿：`Tests 12 passed (12)`（`post-fix-green2.log`）。
- **相邻 suite**：同 BUG-834 的三组 host suite（55 + 22 + 13 全绿）与 host typecheck。
