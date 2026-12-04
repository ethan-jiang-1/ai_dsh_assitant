---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-300：`executeDeskRelocation` 全员停用时跳过清理旧绑定，并发删席时漏检冲突并永久孤立新会话与日程；`executeSeatRotation` 亦未拦停用态

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（搬家/轮转状态机在全员停用、并发删席、并发停用三条并发分支下存在孤儿会话泄漏）｜发现：2026-12-04（源码深度审计（`packages/cabinet-core/src/roster/rotation.ts`））｜状态：排查中

## 现象与现场证据

1. [rotation.ts](../../../packages/cabinet-core/src/roster/rotation.ts#L293-L301) `activeSeats.length === 0` 时直接返回，既不摘除已停用席的 `currentSessionId` 也不归档 `disabledSeatSessions`。
2. 第 378–384 行 `if (current !== undefined && ...)` 在 Phase 0–3 期间 `item.seat.id` 被删除导致 `current === undefined` 时跳过冲突回滚，留下未归档 `newSessionId` 与迁移日程。
3. 第 154–161 行 `executeSeatRotation` 未检查 `current.disabled === true` 仍向已停用席位提交新实时会话。

## 根因（读码确认）

- 早退与 Phase 4 冲突校验仅考虑 `preset`/`currentSessionId` 变更，漏判席位消失与停用迁移。

## 复现

1. 清单内所有席位均为 `disabled: true` 但带有 `currentSessionId` 时执行 `executeDeskRelocation`：旧会话原封不动。
2. 搬家 `createSession` 耗时期间并发删除其中某席：提交后留下孤儿新会话且结果列表仍报告成功。

## 修复方案（候选，未选定）

- **方案 A**：全停用分支同样清空 `disabled` 席位的 `currentSessionId` 并归档 `disabledSeatSessions`；Phase 4 将 `!current || current.disabled === true` 视为并发冲突执行回滚；`executeSeatRotation` Phase 4 拒绝对已停用席位绑定新会话。
- **方案 B**：对搬家与席位增删改在宿主层施加统一 manifest 写互斥（代价：仍需内核状态机自身守好并发边界）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
