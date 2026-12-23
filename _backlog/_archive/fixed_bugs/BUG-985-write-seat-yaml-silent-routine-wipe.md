---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-985：`writeSeatYaml` 在既有 `seat.yaml` 含任一非 routine 校验错误时静默抹除全部内嵌 `routines`

> 严重级别：P1（保存席位配置会不可逆地静默清空用户已配置的例程列表，违背 `data-model.md` §2 保护契约）｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Roster/Pack）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（bcc67cdc）检出 7 项问题并已全部原地修绿（135/135 + tsc）｜去向：none

## 抓法
`pnpm exec tsx -e` 实跑故障路径探针 `PROBE H`。

## 现象与现场证据
- 在既有 `advisors/alpha/seat.yaml` 写入合法 `routines: [{ id: 'daily-brief', ... }]` 及一个未知字段 `unknownCustomField: 123` 后调用 `writeSeatYaml(dataDirH, seat)`，返回后 `keeps routines after writeSeatYaml? false`（`daily-brief` 被静默删除）。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/roster/pack.ts:663-682` 仅在 `parseAndValidateSeatYaml(raw.value, seat.id)` 返回 `kind === 'ok'` 时保留 `existingRoutines`；任一无关字段校验失败即让 `existingRoutines = undefined` 并直接覆写文件。

## 复现
1. 在 `advisors/alpha/seat.yaml` 放置合法 `routines:` 段与一个未知键 `unknownCustomField: 123`。
2. 调用 `writeSeatYaml(dataDir, seat)`。
3. 重读 `seat.yaml`，`routines:` 段已彻底消失。

## 修复方案（候选，未选定）
- 方案 A（推荐）：当 `raw.value` 是含 `routines` 数组的对象时，独立用 `parseRoutineSpec` 解析保留 `routines`（不因无关字段失败而丢弃）。（代价：兼容温和的 schema 漂移，杜绝静默丢数据。）
- 方案 B：既有 `seat.yaml` 校验非 `ok` 时直接中止 `writeSeatYaml` 抛错。（代价：最安全，但需调用方处理损坏恢复。）
## 修好定义
- 值域：既有 `seat.yaml` 含无关未知字段导致整体校验失败时，`writeSeatYaml` 仍通过 `parseRoutineSpec` 独立保留合法 `routines`（`tests/core/roster-and-rotation.spec.ts` BUG-985）。
- 表示：不适用（YAML 保留逻辑）。
- 时序：覆写 `seat.yaml` 不静默清空用户例程。
- 相反证据：对齐 `data-model.md` §2。
