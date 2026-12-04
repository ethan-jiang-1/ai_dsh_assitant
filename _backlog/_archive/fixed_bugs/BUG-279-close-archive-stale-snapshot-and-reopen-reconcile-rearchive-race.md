---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-279：`closeAndArchiveMatter` 8 秒后用旧快照覆写并发更新；`reopenMatter` 先落盘后解档被轮询翻回归档

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（结案巩固期间产生的新交付目录会丢失；恢复归档若遇 `unarchiveSession` 稍慢即被 `GET /api/cabinet.state` 瞬间再次归档）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2141-L2160) `closeAndArchiveMatter` 先读 `current`，`await consolidateSessionNow(..., 8000)` 后直接提交 `{ ...current, status: 'archived' }`（未重读最新 `MatterRecord`）。
2. 第 2191–2197 行 `reopenMatter` 先 `host.commitMatter(reopened)` 且从 `prevArchivedSids` 删除该会话，再异步 `await unarchiveSession(...).catch(...)`；期间任一 `/api/cabinet.state` 触发第 824 行 `reconcileActiveMatters` 看到旧会话仍在 `archivedSessionIds`，立即将专事重新写回 `'archived'`。

## 根因（读码确认）

- 跨 `await` 提交旧快照与「状态翻活在原会话解档之前」形成双重竞态。

## 复现

1. 发起 `reopenMatter(matterId)` 时延后 `unarchiveSession` 结算并在期间触发一次 `reconcileActiveMatters()`：专事瞬间重回 `archived` 且后续 `domain/changed` 不再恢复它。

## 修复方案（候选，未选定）

- **方案 A**：`reopenMatter` 必须先 `await unarchiveSession` 成功（失败则直接抛错不写盘）再提交 `host.commitMatter`；`closeAndArchiveMatter` 巩固后重读最新 `MatterRecord` 再合并归档字段。
- **方案 B**：为 `reopenMatter` 与 `reconcileActiveMatters` 共用专事级 RMW 队列锁（代价：需注意与 `domain/changed` 回调的重入锁顺序）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
