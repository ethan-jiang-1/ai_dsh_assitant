---
status: 已修
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-697：DREAM 取消的运行在下次触发时复活旧 staging/<runId>.json，且租约围栏未校验 generation/expiresAt/activeRunId

> 严重级别：P1（用户明确取消的后台整理草稿被重新发布且并发围栏失效）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S5 回归 core 5 绿 + dream 4 绿 + client 7 绿 · 相关 host/核心 suite 53 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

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

## 修好定义

1. cancelQueued 清除 staging/<runId>.json；findResumableStagedRun 跳过 error.code==='ABORTED'。
2. assertLeaseAndActive 校验 state.activeRunId、state.generation === lease.generation、expiresAt 未过期；否则 LEASE_LOST。
3. 回归覆盖 cancel 清 staging 与 generation fence。

## 修复落地（2026-12-20）

- 变更：`src/host/dream-coordinator.ts` `cancelQueued` 取消运行后 `deleteDreamStaging`；`findResumableStagedRun` 跳过 `error.code === 'ABORTED'`；`assertLeaseAndActive` 增加 `state.activeRunId`、`generation === lease.generation`、`expiresAt > now` 三项围栏。
- 回归：`tests/host/dream-coordinator-and-facade.spec.ts` BUG-697：stage publish 回调内取消 → interrupted/ABORTED 且 staging absent；stage 中 generation+1 → LEASE_LOST。
