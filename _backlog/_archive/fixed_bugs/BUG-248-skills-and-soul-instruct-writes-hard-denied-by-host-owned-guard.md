---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-248：内置 Skill 与默认人设指示幕僚直接写 `advisors/<seatId>/MEMORY.md` 与 `shared/commitments.md`，与同步硬守卫冲突

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 多份内置 Skill 与默认席位人设直接指示顾问/专席通过文件工具写入以下路径：
   - [self-reflection/SKILL.md](../../../packages/dsh-smart-assistant/presets/assistant/skills/self-reflection/SKILL.md#L24-L27) 与 [memory-hygiene/SKILL.md](../../../packages/dsh-smart-assistant/presets/assistant/skills/memory-hygiene/SKILL.md#L16-L19) 将 `advisors/<seatId>/MEMORY.md` 标为可写入目标（且未给专席替代工具：`remember_preference` 仅挂载在主理人且仅写 `USER.md` / `shared/MEMORY.md`）；
   - [secretary/SOUL.md](../../../packages/dsh-smart-assistant/seeds/default-showcase/advisors/secretary/SOUL.md#L7) 指示机要秘书「记录到 `shared/commitments.md`」（`secretary` 无 `remember_preference`，且 `shared/commitments.md` 位于 `deskDir` 之外）。
2. 但同步硬守卫 [guard.ts](../../../packages/cabinet-core/src/ifc/guard.ts#L325-L339) 将任何对 `advisors/<seatId>/MEMORY.md` 的 `write`/`edit` 归类为 `hostOwned` 并 unconditionally **硬拒绝**（`hard-deny`），提示「记忆条目走 remember_preference」——而专席既没有 `remember_preference`，也无法覆盖 `advisors/<seatId>/MEMORY.md`，模型按 Skill 指引操作必撞硬墙。

## 复现线索

1. 源码对照：
   - [guard.ts](../../../packages/cabinet-core/src/ifc/guard.ts#L325-L339) 第 330–332 行对 `(?:SOUL|MEMORY)\.md$` 返回 `formatThreePartRefusal`；
   - [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L191-L194) 第 193 行明确限制只有 `primarySeat.id` 注册 `remember_preference`；
   - [self-reflection/SKILL.md](../../../packages/dsh-smart-assistant/presets/assistant/skills/self-reflection/SKILL.md#L22-L27) 第 26 行表格与 [secretary/SOUL.md](../../../packages/dsh-smart-assistant/seeds/default-showcase/advisors/secretary/SOUL.md#L7) 第 7 行要求直接落盘上述文件。

## 修复方案（候选，未选定）

- 对齐 Skill / 默认 SOUL 与运行时真实工具边界：明确专席通过主题笔记 `advisors/<seatId>/topics/*.md`（或由宿主巩固/专用安全工具）沉淀专属经验与承诺，不在 Skill/SOUL 中诱导调用必被 `hostOwned` 硬拒的直写操作。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
