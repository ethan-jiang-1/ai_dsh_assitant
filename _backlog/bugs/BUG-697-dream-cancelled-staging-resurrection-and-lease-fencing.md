---
status: 排查中
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-697：DREAM 取消的运行在下次触发时复活旧 staging/<runId>.json，且租约围栏未校验 generation/expiresAt/activeRunId

> 严重级别：P1（用户明确取消的后台整理草稿被重新发布且并发围栏失效）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

读码审计：对照 `docs/contracts/data-model.md` 的 DREAM 状态机与 `dream-coordinator.ts`，静态确认 `cancel` 未清 staging 且 `findResumableStagedRun` 会拾回 `interrupted`，`assertLeaseAndActive` 不校验 `generation`/`expiresAt`/`activeRunId`。

## 现象与现场证据
- 读码检查 [dream-coordinator.ts](../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts#L387-L405)（`cancel` 将运行标为 `status: "interrupted"` 但未删除 `staging/<runId>.json`）、[dream-coordinator.ts](../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts#L550-L559)（`findResumableStagedRun` 恢复所有 `status === "interrupted"` 且含 staging 的运行）与 [dream-coordinator.ts](../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts#L602-L614)（`assertLeaseAndActive` 仅检查 `lease.owner` 与 `status === "running"`）。

## 根因（读码确认）
- 主动取消（`ABORTED`）与异常中断混用同一 `interrupted` 状态且未清除 staging；租约校验遗漏 `lease.generation`、`lease.expiresAt` 与 `state.activeRunId`。

## 复现
1. 在 DREAM 写出 `staging/<runId>.json` 后调用 `cancel()`。
2. 再次触发 DREAM，观察 `findResumableStagedRun()` 拾取已取消的旧 staging 并继续发布。

## 修复方案（候选，未选定）
- 方案 A：`cancel()` 时原子删除对应 `staging/<runId>.json` 并在 `findResumableStagedRun()` 排除 `error.code === "ABORTED"`，同时在 `assertLeaseAndActive` 校验 `generation`、`expiresAt` 与 `state.activeRunId`（代价：极低）。
- 方案 B：引入独立终态 `cancelled` 区分用户取消与崩溃 `interrupted`（代价：需扩展前端状态枚举与文案）。
