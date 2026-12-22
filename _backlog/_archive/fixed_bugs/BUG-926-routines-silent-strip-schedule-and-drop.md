---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-926：loadRoutines/parseRoutineSpec 静默剥离非法 schedule（含 GMT/+08:00）并丢弃畸形元素（BUG-861 邻格）

> 严重级别：P1（损坏 fail-open / 静默丢数据）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S5 4-shot 对抗复核抓出 #1–#10（未索引同级机密目录、目标 skills/knowledge 软链与 boundaries、routines/matters 软链与 EACCES、telemetry 恶意字段形状、散文隔开缩进父子与重复 Undo 定位、标点噪声与 4 字中文证据、DREAM_JOURNAL_LIMIT 死常量、假绿测试加固）已当场修齐；#10（addDreamSuppression 调用顺序）纳入紧邻的 S6 统一前置守卫 ｜ 去向：none

## 抓法
围绕 Round-5 `BUG-861`（收紧 `isValidTimeZone`）审计 `src/core/roster/routines.ts:112,151-152,160` 并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `routines.ts:112,151-152`：`parseSchedule` 返回 `undefined` 后，仍返回含 `enabled: true` 但缺失 `schedule` 字段的 `RoutineSpec`。
- 源码 `routines.ts:160`：对 `parseRoutineSpec` 返回 `undefined` 的元素直接跳过并返回 `{ kind: 'ok', value: out }`。
- 实跑探针输出：`P_ROUTINES: {"kind":"ok","len":1,"enabled":true}`（`schedule` 被静默剥离）。

## 根因（读码确认）
- `loadRoutines` 对单条/字段解析失败静默丢弃而非返回 `corrupt`，下次 `saveRoutines` 即永久擦除用户数据且无隔离备份。

## 复现
1. 在 `shared/routines.json` 写入 `trigger: "schedule", enabled: true, schedule: { kind: "cron", expr: "0 9 * * *", timeZone: "GMT" }`。
2. 调用 `loadRoutines(dataDir)`，观察返回 `kind: "ok"` 且 `value[0].schedule` 为 `undefined`。

## 修复方案（候选，未选定）
- 方案 A：当 `trigger === 'schedule'` 但 `parseSchedule` 失败或数组存在非法元素时，`loadRoutines` 返回 `corrupt`（并列明错误字段/下标）（代价：升级后若旧数据含 `GMT` 需显式迁至 `UTC` 或在报错中提示）。
- 方案 B：在 `isValidTimeZone` 中显式兼容 `GMT`/`UTC` 别名，但其余非法字段仍返回 `corrupt`（代价：需核对 DSH 上游 `ScheduleService` 实际接受集合）。

## 修好定义
- 值域：`tests/core/round4-r6-roster-matters.spec.ts` `BUG-926 / BUG-927` — 使用真实字段 `expression` 测试 `GMT` 与混合 `[valid, invalid]` 数组。
- 表示：saveRoutines 对 escaped/unreadable 抛错拒绝覆盖。
- 时序：不适用 + 理由：纯同步读取校验。
- 相反证据：既有合法例程测试全绿。
