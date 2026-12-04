---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-260：`/api/cabinet.seat` 允许写入不存在的 `canConsult` 幽灵席位，且 `CabinetPanel` 切子页签直接丢失未保存草稿

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `POST /api/cabinet.seat`（`create` 与 `update`）对 `body.canConsult` 仅过滤是否为字符串数组，不校验元素是否是已配置且未删席位的合法 ID，导致不存在的幽灵席位 ID（如 `["secretary", "nonexistent-ghost-seat"]`）被 HTTP `200` 接受并持久化进 `cabinet.yaml`。
2. 在「幕僚与工作台」打开「新增席位」或「编辑席位」表单并填写了一半输入后，只要切换顶部的子页签（例如切到「档案与冲突」再切回「幕僚」），组件状态即重设或销毁 `draft`，未保存的表单草稿被静默清空，无任何保留或二次确认提示。

## 复现线索

1. 源码位置：
   - [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L541) 与 [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L603)。
   - [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 顶部子页签切换逻辑。
2. 隔离 CDP 探针（`explore_r3.mjs`）实测输出：
   - `[R3] seatApiRes.updBadConsult: {"status":200,"canConsult":["secretary","nonexistent-ghost-seat"]}`
   - `[R3] seatDraftLostOnTabSwitch: {"formPresentBefore":9,"formPresentAfter":0}`

## 修复方案（候选，未选定）

- 在 `handlePostSeat` 校验 `canConsult` 必须全部属于当前已存在席位且不能包含自身，否则返回 HTTP `400` 明确错误信息。
- 在 `CabinetPanel` 将未保存的席位编辑草稿暂存到模块级/组件外草稿映射（或切页签前给出未保存拦截提示）。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。 并按 Slice 6 保留 `CabinetPanel` 子页签未保存草稿（客户端保持 <= 3,000 LOC）。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5 & Slice 6）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
