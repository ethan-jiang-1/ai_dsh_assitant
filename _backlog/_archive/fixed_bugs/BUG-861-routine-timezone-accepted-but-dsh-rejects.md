---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-861：parseRoutineSpec 接受 DSH 会拒的时区拼写（EST/CET/GMT/+08:00）与 cron 别名（mon-fri）：创建保存后同步抛错回滚

> 严重级别：P2（校验分叉：parse 通过、payload 能造，DSH create 才抛 `time_zone must be UTC or a valid IANA Area/Location name`，routine 先保存再回滚 422）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s4-routine-time.spec.ts + tests/host/round5-s4-routine-canonical.spec.ts 10/10 绿（修前 7 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 值域/表示差分：把 `Intl.DateTimeFormat` 能接受的时区（EST/CET/GMT/+08:00）与 cron 名字（mon-fri）喂 `parseRoutineSpec` 和 `toRoutineSchedulePayload`，再用 DSH 的 `canonicalizeTimeZone` / create 对照。

```
node --import tsx/esm runtime/tmp/scratch/round5/roster/probe-routine-timezone-parse.ts
```

## 现象与现场证据

```
{"timeZone":"EST","dshCreate":"throws: time_zone must be UTC or a valid IANA Area/Location name.","acceptedByRoutineParser":true,"routinePayloadBuilt":true,...}
{"timeZone":"GMT","dshCreate":"throws: time_zone must be UTC or a valid IANA Area/Location name.","acceptedByRoutineParser":true,...}
{"timeZone":"+08:00","dshCreate":"throws: time_zone must be UTC or a valid IANA Area/Location name.","acceptedByRoutineParser":true,...}
{"declared":"0 9 * * mon-fri","payloadBuilt":true,"dshStoredExpression":"rejected: cron.expression day-of-week field element \"mon-fri\" must be *, a value, a-b, */n"}
```

- 源码：`packages/dsh-smart-assistant/src/core/roster/routines.ts:44-50` 的 `isValidTimeZone` 只调 `Intl.DateTimeFormat`；`:37` 的 `FIVE_FIELD_CRON_RE = /^\S+(?:\s+\S+){4}$/` 只数空格段。DSH `canonicalizeTimeZone` 要求 UTC 或 canonical `Area/Location`（`vendor/dsh/packages/util/time/src/instant.ts:275-300`），cron 解析拒字母星期。
- 合同：`docs/testing.md:114` 值域轴；`docs/contracts/product.md:9`「Routines 流程规则经 … 原生 `ctx.schedule` / `/routine` 统一承接」。

## 根因（读码确认）

routine 侧校验比 DSH ScheduleService 宽：`Intl` 接受的缩写/偏移时区、任意五段 cron 都通过 parse，直到 sync 调 DSH create 才抛错，createRoutine 随后删除刚保存的 routine 并 422。

## 复现

1. `POST /api/cabinet.routine {action:'create', trigger:'schedule', enabled:true, schedule:{kind:'daily', time:'09:00', timeZone:'EST'}, ...}`。
2. `parseRoutineSpec` 接受、`toRoutineSchedulePayload` 有值。
3. DSH create 抛 `time_zone must be UTC or a valid IANA Area/Location name` → sync error → routine 被回滚 422。cron `0 9 * * mon-fri` 同理。

## 修复方案（候选，未选定）

- 方案 A：在 host create/validate 预校验用 DSH 自己的 validator，直接 400 而不是保存后回滚。代价：core 不能 import `@deepseek-ai/dsh-schedule`，要放 host 或抽纯规则。
- 方案 B：把 core 正则对齐 DSH：时区 `UTC` 或 `/^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)+$/`，cron 只收数字/* 形式。代价：要持续跟踪 DSH parser 变化。
- 方案 C：保留宽松 parse，但 sync 出错时把字段级错误回传 UI。代价：仍是先保存后删的 UX。

## 修好定义

- 值域：`EST` / `CET` / `GMT` / `+08:00` 时区与 `mon-fri` cron 的 schedule 被 parse 期丢弃，`createRoutine` 直接 400 拒绝（不再保存后 422）。`it('BUG-861 值域: DSH 会拒的时区/cron 在 parse 期被丢弃 schedule')`
- 表示：`UTC`、`Asia/Shanghai`、`Etc/UTC` 与合法数值 cron 仍接受。`it('BUG-861 表示: 合法时区与 cron 仍接受')`
- 时序：createRoutine 用 EST → 拒绝且 routines.json 不新增（不留半成品）。`it('BUG-861 时序: 无效时区 create 不落盘')`
- 相反证据：`docs/contracts/data-model.md:20` 的 routines 声明合同；既有合法 routine 用例不改。
