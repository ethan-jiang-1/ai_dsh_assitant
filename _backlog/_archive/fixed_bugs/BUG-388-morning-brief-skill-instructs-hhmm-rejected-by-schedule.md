---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-388：`morning-brief` 技能指令要求模型传 `HH:mm`（`'09:00'`），遭 `@deepseek-ai/dsh-schedule` `invalid_rule` 硬拒

> 严重级别：P1（模型按内置技能指引调用 `schedule_create` 必然报错失败）｜发现：2026-12-05（Charter 6 源码审计 + 上游 `domain.ts` 实测）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/presets/assistant/skills/morning-brief/SKILL.md`](../../../packages/dsh-smart-assistant/presets/assistant/skills/morning-brief/SKILL.md#L17-L18)
  - [`vendor/dsh/packages/schedule/schedule/src/domain.ts`](../../../vendor/dsh/packages/schedule/schedule/src/domain.ts#L339-L340)、[`domain.ts`](../../../vendor/dsh/packages/schedule/schedule/src/domain.ts#L521-L529)
- 跑过：`TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm` 调用上游 `parseWeeklyInput` / `parseAtInput`
- 看到输出：
  - `parseWeeklyInput({ weekdays: [5], time: '09:00', time_zone: 'Asia/Shanghai' })` → `invalid_rule weekly.time must use HH:mm:ss with optional 1-3 fractional digits, without leap seconds or 24:00.`
  - `parseAtInput('2026-12-10T09:00+08:00')` → `invalid_rule at must use YYYY-MM-DDTHH:mm:ss ...`
  - `parseAtInput({ date: '2026-12-10', time: '09:00', time_zone: 'Asia/Shanghai' })` → `invalid_rule Local at requires date YYYY-MM-DD and time HH:mm:ss ...`

## 根因（读码确认）
`morning-brief/SKILL.md:17-18` 在模型可见的英文指令中写明 `weekly: { weekdays: [...], time: '09:00', time_zone: '<IANA>' }` 以及 `09:00 on that date`，但上游 `@deepseek-ai/dsh-schedule`（`domain.ts:339-340, 401-402, 521-529`）严格要求 `HH:mm:ss`（可选 1–3 位小数秒），缺少 `:ss` 即抛出 `ScheduleInputError('invalid_rule')`。与 BUG-379（`routines.ts`）互为上下游姊妹缺陷。

## 复现
1. 加载 `morning-brief` 技能，按 `SKILL.md:17-18` 的示例参数调用 `schedule_create`（`weekly.time = '09:00'` 或 `at` 省略秒数）。
2. 观察上游 `parseWeeklyInput` / `parseAtInput` 抛出 `ScheduleInputError('invalid_rule')`。

## 修复方案（候选，未选定）
- 方案 A：将 `morning-brief/SKILL.md:17-18` 中的 `time` 与 `at` 示例统一改为 `'09:00:00'`（`HH:mm:ss`），并显式注明不可省略秒数。（代价：零运行态复杂度；需复核涉及该技能文字的评测/回放夹具。）
- 方案 B：除修正 `SKILL.md` 外，在 `cabinet-roster` 对 `schedule_create` / `schedule_update` 的 `tools/pre-execute` 钩子将两段 `HH:mm` 规范化为 `HH:mm:00`。（代价：容忍模型偶发漏写 `:00`，但增加宿主侧参数改写耦合。）

## 修好定义

- morning-brief/SKILL.md 全量改用 HH:mm:ss（09:00:00）示例并通过真实 @deepseek-ai/dsh-schedule parseWeeklyInput / createAtScheduleRecord 校验。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 5）
- 关联验证套件：[cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
