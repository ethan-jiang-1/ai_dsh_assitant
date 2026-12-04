---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-353：`POST /api/cabinet.turn-intent` 允许无派单权的幕僚会话与主理人自指派设置 `delegateSeatId`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

`handleTurnIntent` 仅检查 `delegateSeatId` 对应的席位是否存在且未禁用，既不检查 `sessionId` 所属当前席位是否允许派单（`canDispatch`）与是否主理人表面，也不校验目标是否在 `canConsult` 内及是否等于自身。实测可对 `finance` 1v1 专席（`canDispatch: false`）写入 `delegateSeatId: "research"`，也可对主理人自己写入 `delegateSeatId: "chief"`，均返回 HTTP `200` 并持久化到 `turnIntentBySession`。

## 复现线索

1. 源码位置：[cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L1108-L1140) `handleTurnIntent`。
2. 隔离探针（`explore_r4.mjs`）实测输出：
   - `[R4] turnIntentApi.specDelegate: {"status":200,"body":{"ok":true,"sessionId":"session-finance-1v1","intent":{"depthMode":"deep","explicitDepth":true,"delegateSeatId":"research"},...}}`
   - `[R4] turnIntentApi.primaryDelegateSelf: {"status":200,"body":{"ok":true,...,"delegateSeatId":"chief"}}`

## 修复方案（候选，未选定）

- 设置非空 `delegateSeatId` 时校验该 `sessionId` 必须属于主理人前台或专事会话（主理人拥有 `canDispatch`），且目标席位必须属于 `primary.canConsult` 且不得等于当前席位，违者返回 HTTP `400`/`403`。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
