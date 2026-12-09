---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-450：空闲 `turned` 专事在左侧动作板被无条件归入「办理中」，与真实运行态及顶栏「对话中」口径冲突

> 严重级别：P1（核心导航状态失真：全部已停跑的专事均错标为「办理中」并显示进行中圆点）｜发现：2026-12-07（用户截图反馈 + 实查 live `/api/cabinet.state` + 读码确认）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试、`pnpm check` 与 `pnpm cdp:journeys` 均通过 ｜ 去向：none

## 现象与现场证据

- 用户在 dev Web UI 截图反馈：左侧「办理中（4）」分组下的「户外 Party 采购方案（水果+烧烤）」显示进行中圆点与「办理中」，但点进会话顶栏显示蓝色「对话中」，且向模型询问时模型明确回答「这份活早就干完了，不是还在跑」。
- 实时查询运行中实例 `GET /api/cabinet.state`：`activeDispatches` 为 `[]`（0 个运行中派单），而左侧「办理中」组内全部 4 条专事均为 `status: "turned"`，无任何后台任务在运行。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) `classifyMatterForBoard` 将空闲态 `matter.status === 'turned'` 与真在运行的 `nativeStatus?.running || nativeSummary?.running || runningDsp || matter.status === 'active'` 并列归入 `bucket: 'active'`，并渲染 `ongoing` 圆点与「办理中」。
- [`packages/dsh-smart-assistant/src/client/chrome/cards.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) 与 [`packages/dsh-smart-assistant/src/client/sidebar-slots.ts`](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 将 `turned` 标成运行蓝态 `['run', '对话中']`，导致左侧栏、会话顶栏与模型自述三处语义冲突。

## 复现

1. 启动 dev Web UI（`pnpm start`），观察左侧动作板「办理中」分组。
2. 任意专事完成回合或答完待决项后处于 `status: "turned"` 且无运行中会话/派单。
3. 左侧栏仍持续将该专事显示在「办理中」并带进行中圆点。

## 修复方案（选定）

- 在 `action-board.ts` `classifyMatterForBoard` 中，将 `bucket: 'active'`（办理中）严格限定为真正运行中的专事（`nativeStatus?.running || nativeSummary?.running || dsp || matter.status === 'active'`）；空闲 `turned` 专事归入 `bucket: 'done'`，有成果显示「N 份成果 · 可归档」，无成果显示「有新回复 · 可归档 / 已回复 · 可归档」。
- 同步收敛 `cards.ts` 与 `sidebar-slots.ts` 的 `turned` 状态展示为中性态（无运行蓝底）：有交付目录时与 `reviewOnly` 对齐为「待你复核」，无交付目录为「已回复」。

## 修好定义

1. 空闲且非等待拍板的 `turned` 专事（无论有无交付目录）不再落入「办理中」，而是落入「已交卷」并展示诚实副标，顶栏与侧栏口径一致。
2. 真正运行中的 `turned` 专事（`nativeStatus.running === true` 或存在运行中派单）仍落入「办理中」并显示 `ongoing` 圆点。
3. 回归测试覆盖空闲与运行中互补双态，且不突破 Gate 7b 客户端字符预算。

## 验收证据

- `tests/client/action-board-and-native-ux.spec.ts` 新增 `BUG-450` 互补双态回归（通过）。
- `docs/contracts/data-model.md` 同 diff 更新空闲 `turned` 语义。
- `pnpm cdp:journeys` 11/11 全绿，`pnpm start --fresh` 后实查 live `/api/cabinet.state` 确认「办理中」零误报，`pnpm check` 全绿。
