---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-280：`reconcileActiveMatters` 借 `updatedAt` 屏蔽磁盘待拍板项，且 `latestMatterReply` 跨轮不清零重播旧内容

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P2（未答复过的专事只要任何回调刷新了 `updatedAt`，`reconcileActiveMatters` 就拒绝提取 `pendingItems`；空回合同样重放上一轮摘要）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L856-L868) `const answeredStamp = current.pendingAnsweredAt ?? current.updatedAt`，由于派单/回复更新都会在交付写盘后推新 `updatedAt`，致 `answeredSinceDelivery` 恒为 `true`。
2. 第 285 行与 777 行 `latestMatterReply` 仅在 `agent/disposed` 时删除，第 2 轮无新 `assistant/message` 结束时重跑第 1 轮正文提取，可能复活已解决待办。

## 根因（读码确认）

- 混用一般修改时间戳充当「主人答复过待拍板项」证据；每轮状态未在 `turn/start` 或 `turn/end` 末尾消费后复位。

## 复现

1. 专席写完含 `## 待主人拍板` 文件后，派单回调推新 `updatedAt`（未设 `pendingAnsweredAt`），再跑 `reconcileActiveMatters()` 观察 `pendingItems` 为空。
2. 专事第 1 轮正文产生待拍板项并经接口清空后，第 2 轮异常空结束，观察旧待拍板项从 `latestMatterReply` 复活。

## 修复方案（候选，未选定）

- **方案 A**：`answeredSinceDelivery` 只应采信 `current.pendingAnsweredAt`；`handleMatterTurnEnd` 消费 `latestMatterReply` 后及 `turn/start` 时立即清除该会话缓存。
- **方案 B**：仅在交付物文件内不含待拍板段落或被显式标记答复时停止再提取（代价：需补存量老数据迁移回归）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
