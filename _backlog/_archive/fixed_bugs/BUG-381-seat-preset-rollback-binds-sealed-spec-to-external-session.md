---
status: 已修
severity: P0
opened: 2026-12-05
---

# BUG-381：`handlePostSeat` 切档轮转失败后 `restoreSeatSpec` 把旧 `cabinet-sealed`/`confidential` 写回已绑定 `cabinet-external` 的新会话

> 严重级别：P0（安全档位分裂脑：名册声明为 `cabinet-sealed` + `confidential`，实际绑定会话却是带外网能力的 `cabinet-external`）｜发现：2026-12-05（Charter 2 源码审计 + `lib/roster.js` 真实复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L450-L487)、[`cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L667-L695)
  - [`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1959-L2072)
  - [`packages/cabinet-core/src/roster/rotation.ts`](../../../packages/cabinet-core/src/roster/rotation.ts#L229-L266)
- 跑过：`node runtime/tmp/scratch/charter-2/repro_extra.mjs`（`reproRestoreSeatSpecDesync`）
- 看到输出：
  - 将 `finance` 从 `cabinet-sealed` / `confidential` 修改为 `cabinet-external` / `internal`，若 `executeSeatRotation` 第 6 步归档旧会话时抛出 `WorkspaceActiveSessionError`：
    HTTP 返回 `409` `{ ok: false, error: 'session still has active workspace activity' }`；
    但名册 `cabinet.yaml` 已变为 `{ id: 'finance', preset: 'cabinet-sealed', clearance: 'confidential', currentSessionId: 'sess-2' }`，而 `sess-2` 实际创建时的 DSH `agentPreset` 为 `cabinet-external`！

## 根因（读码确认）
`cabinet-routes.ts:667` 先提交新 `preset` 至 `cabinet.yaml`，随后第 682 行调用 `rotateSeat(seatId)`。`executeSeatRotation` 在第 1–4 步已用**新预设**创建了 `newSessionId`（`sess-2`）、迁移了日程并把 `currentSessionId: newSessionId` 写入 `cabinet.yaml`；若第 6 步 `archiveSession(oldSessionId)` 抛出 `WorkspaceActiveSessionError`，`rotateSeat` 整体抛错，触发第 687 行 `restoreSeatSpec(..., existing)`。`restoreSeatSpec`（第 468–471 行）刻意保留 `latest.currentSessionId`（`sess-2`）却把 `existing.preset`（`cabinet-sealed`）与 `existing.clearance`（`confidential`）覆盖写回，造成高密名册元数据绑定外联运行态会话的严重分裂脑。

## 复现
1. 对存在活跃工作区记录或延迟归档碰撞的 `cabinet-sealed` 席位调用 `POST /api/cabinet.seat`（`action: 'update'`）切换为 `cabinet-external` / `internal`。
2. 令 `executeSeatRotation` 在第 4 步提交新会话后于第 6 步 `archiveSession(oldSessionId)` 抛出 `WorkspaceActiveSessionError`。
3. 检查接口返回 409 的同时，核对 `cabinet.yaml` 中 `currentSessionId` 指向新 `cabinet-external` 会话而 `preset`/`clearance` 被回滚为 `cabinet-sealed`/`confidential`。

## 修复方案（候选，未选定）
- 方案 A：以第 4 步清单提交为不可逆点——`executeSeatRotation` 在第 4 步成功后若第 6 步 `archiveSession` 遇到 `WorkspaceActiveSessionError`，仅记 warn 告警并返回而不抛出（对齐 `executeDeskRelocation` 的 `roster-bridge.ts:2180-2184` 做法），同时 `restoreSeatSpec` 禁止在 `latest.currentSessionId !== existing.currentSessionId` 时把旧预设回写到新会话。（代价：彻底杜绝分裂脑；极少数归档冲突时旧会话暂留未归档，下次调和可补归档。）
- 方案 B：在 `rotateSeat` 调用前预检旧会话无活跃活动（或传安全归档选项），并在 `WorkspaceActiveSessionError` 时保持新会话+新预设不变、以 `archiveWarning` 随成功响应告知调用方。（代价：保留旧会话未归档的显式可观测信号，同时保证名册与运行态预设一致。）

## 修好定义

- 切档轮转第 4 步提交新预设与会话后若第 6 步旧会话 archiveSession 抛 WorkspaceActiveSessionError 只告警不回滚旧预设。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 3）
- 关联验证套件：[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
