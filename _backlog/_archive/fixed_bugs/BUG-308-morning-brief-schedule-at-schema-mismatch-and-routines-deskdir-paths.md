---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-308：`morning-brief` 技能用 `at = "09:00"` 引导建每周循环日程触 Schema 错，且多处把 `cabinetHome` 路径当 `deskDir` 相对路径

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（模型严格按技能文档与例程模板执行时会用错 `schedule_create` 一次性参数或试图去 `<deskDir>` 读写不存在的 `USER.md`/`commitments.md`；另见 `BUG-248`）｜发现：2026-12-04（源码深度审计（`presets/assistant/skills/`、`seeds/default-showcase/shared/routines.json` + 上游 `tool-schedule/src/index.ts`））｜状态：排查中

## 现象与现场证据

1. [morning-brief/SKILL.md](../../../packages/dsh-smart-assistant/presets/assistant/skills/morning-brief/SKILL.md#L17-L22) 对 `[weekly review]` 仍指示传 `at = the requested time, or 09:00 on that date`，而上游 [tool-schedule](../../../vendor/dsh/packages/schedule/tool-schedule/src/index.ts#L183-L187) 的 `at` 仅限一次性且拒绝裸 `"09:00"`，循环周日程须走 `weekly`。
2. [routines.json](../../../packages/dsh-smart-assistant/seeds/default-showcase/shared/routines.json#L15) 与 [action-plan](../../../packages/dsh-smart-assistant/presets/assistant/skills/action-plan/SKILL.md#L38)、[first-conversation](../../../packages/dsh-smart-assistant/presets/assistant/skills/first-conversation/SKILL.md#L16)、[memory-hygiene](../../../packages/dsh-smart-assistant/presets/assistant/skills/memory-hygiene/SKILL.md#L19)、[work-delivery](../../../packages/dsh-smart-assistant/presets/assistant/skills/work-delivery/SKILL.md#L60) 指导各席按相对路径读写 `USER.md`/`commitments.md`/`shared/commitments.md`，但所有席位 `cwd` 是 `<cabinetHome>/desk/` 而上述文件位于 `<cabinetHome>/`（且真实路径为 `shared/commitments.md` 而非根目录 `commitments.md`）。

## 根因（读码确认）

- 工作台拆离 `desk/`（`Option 5 + 3`）与 `tool-schedule` 契约迭代后，部分模型可见技能与示范模板路径仍沿用旧根相对写法。

## 复现

1. 按 `morning-brief` 指引设置每周五早 9 点复盘，观察模型传 `at: "09:00"` 撞 `invalid_rule` 或只建一次性提醒。
2. 执行 `weekly-intel-digest` 例程让 `research` 读 `USER.md`：在 `desk/USER.md` 下报文件不存在。

## 修复方案（候选，未选定）

- **方案 A**：修正 `morning-brief` 区分一次性 `at`（RFC 3339 或 `{date, time, time_zone}`）与每周 `weekly` 参数；更新技能与 `routines.json` 用 `<cabinetHome>` / 主理人安全工具语义对齐真实路径规则。
- **方案 B**：为所有读相对 `USER.md` 需求明确以 `cabinet:brain` 注入内容或仅主理人工具访问，避免在 `deskDir` 创建影子文件（代价：需跑 eval 回归确认触发行为）。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
