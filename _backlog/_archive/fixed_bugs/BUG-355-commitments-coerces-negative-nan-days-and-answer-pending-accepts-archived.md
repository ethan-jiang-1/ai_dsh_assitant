---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-355：`cabinet.commitments` 把负数和非数字 `days` 强行顺延 1 天，且 `answer-pending` 对已归档无待决项专事仍回 200

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `POST /api/cabinet.commitments` 执行 `action: 'postpone'` 时，把负数 `days: -30` 与非法字符串 `days: "abc"` 通过截断夹逼强行当作 `days = 1` 向后顺延 1 天并回传 HTTP `200`，而不报错拒绝无效参数。
2. `POST /api/cabinet.matter` 执行 `action: 'answer-pending'` 时，`answerMatterPendingItems`（第 646 行）遇到 `items.length === 0`（如已归档专事且没有任何 `pendingItems`）会在校验 `itemId` 之前提前 `return matter`，即使调用方传了不存在的 `itemId: 'nonexistent-pi'` 与 `status: 'archived'` 也返回 HTTP `200 ok: true`。

## 复现线索

1. 源码位置：[cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L1223-L1265) 与 [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L637-L650)。
2. 隔离探针（`explore_r4.mjs`）实测输出：
   - `[R4] commitmentsApi.negDays`（`days: -30`）：`{"status":200,...,"dueAt":"2027-12-05T02:24:17.271Z"}`（在 `2027-12-04` 基础上加了 1 天）。
   - `[R4] commitmentsApi.nanDays`（`days: "abc"`）：`{"status":200,...,"dueAt":"2027-12-06T02:24:17.271Z"}`（又加了 1 天）。
   - `[R4] delivAndMatter.bogusPending`: `{"status":200,"body":{"ok":true,"matter":{...,"status":"archived"}}}`。

## 修复方案（候选，未选定）

- `handleCommitments` 校验 `postpone` 的 `days` 必须为 `[1, 365]` 有限整数，否则返回 HTTP `400`。
- `answerMatterPendingItems` 拒绝 `status === 'archived'` 的专事或返回 `409`，并在 `items.length === 0` 且指定 `itemId` 时返回 `404`。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
