---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-651：Growth 提案状态机允许 `dismiss` 已生效记录产生孤儿技能，且 `ingest-deliverable` 静默篡改用户请求的 `scope: 'shared'`

> 严重级别：P1（控制面生命周期与权威作用域失真：已批准技能可被 dismiss 永久脱离撤回链路；UI 选择入共享库对专席交付物会静默落入专席私有库且返回 HTTP 200）｜发现：2026-12-13（E2E HTTP 实测）｜状态：已修 ｜ 去向：[2026-12-06-conversational-capability-growth.md](../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md) ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- 运行 `probe-host-coordinators-and-routes.ts` 与 `probe-extra-checks.ts`（实栈 HTTP 调用 `/api/cabinet.growth`）实测以下两处路由与协调器状态机缺陷：
  1. **`resolveProposal` 缺失状态前置守卫（[`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L685-L785)）**：
     - 对一条 `status === 'applied'` 的技能提案（`skills/audit-playbook/SKILL.md` 已落盘）发送 `POST /api/cabinet.growth { action: 'resolve', id, decision: 'dismiss' }` → 返回 **HTTP `200 { ok: true, record: { status: "dismissed" } }`**：记录翻为 `dismissed`，磁盘上 `SKILL.md` **依然生效**，此后无法再对其发起 `'revert'`（提示或状态错位），造成永久孤儿自定义技能（同根因对比：[`brain-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts#L200-L275) 为防 `BUG-147` 严格校核了 `confirm`/`dismiss` 仅允许 `pending`、`revert` 仅允许 `applied`，而 `growth-coordinator.ts` `resolveProposal` 遗漏所有状态守卫：`confirm` 也可对已 `applied` 记录重复覆盖/`re-ingest` 归档，非 `pending` 的 `prune`/`rule` 也可乱点 `dismiss`）。
  2. **`ingest-deliverable` 静默覆盖人类显式请求的 `scope: 'shared'`（[`growth-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts#L81-L105) + [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L564-L572)）**：
     - 在已由 `finance`（非主入口席）呈递交付物的会话上，经 HTTP 控制面请求 `POST /api/cabinet.growth { action: 'ingest-deliverable', actionUrl, scope: 'shared', confirm: true }`；
     - 因 [`growth-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts#L84-L93) 把 `callerSeat` 设为交付物作者席 `finance`，命中 [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L566) 的 `const scope = input.scope === 'shared' && isPrimary ? 'shared' : 'seat'`；
     - 实测接口返回 **HTTP `200 { ok: true, status: "applied" }`**，但响应体里的实际落盘位置竟是 **`targetScope: "finance"`, `writtenRelPath: "advisors/finance/knowledge/README.md"`**——既未按要求存入共享库，也未报 `403` 或提示（同时 `ingest-deliverable` / `distill-deliverable` 均受 `resolveDeliverableSeat` 用作者 `resolved.seatId` 充当发起者的同样局限）。

## 根因（读码确认）

- [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L685-L785) 的 `resolveProposal` 未在状态流转入口检查 `target.status === 'pending'`（对 `confirm` / `dismiss`）与 `target.status === 'applied'`（对 `revert`），仅依赖分支内隐含逻辑，导致非合法前驱状态被直接提交。
- [`growth-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts#L81-L98) 复用面向模型工具权限控制的 `ingestKnowledgeFile`，把专席会话坐标席位传作 `callerSeat`，使「由主人在 Web 控制面确认入共享库」的 HTTP 请求被当成「专席私自往共享库写」而遭到静默降级为专席私有库且返回成功 `200`。

## 复现

1. 向一条 `status: 'applied'` 技能提案发 `POST /api/cabinet.growth`（`action: 'resolve'`, `decision: 'dismiss'`），观察返回 200 且文件仍留存磁盘。
2. 对 `finance` 专席会话呈递的交付物调用 `POST /api/cabinet.growth`（`action: 'ingest-deliverable'`, `scope: 'shared'`, `confirm: true`），观察返回 HTTP 200 但实际写入 `advisors/finance/knowledge/`（可用 `probe-host-coordinators-and-routes.ts` 与 `probe-extra-checks.ts` 复现）。

## 修复方案（候选，未选定）

- **方案 A**：在 `resolveProposal` 入口统一强制单调状态机守卫（`confirm`/`dismiss` 仅允许 `status === 'pending'`，否则返回结构化错误 / HTTP 409；`revert` 仅允许 `status === 'applied'`）；并在 `growth-routes.ts` 的 `ingest-deliverable` 路由层显式传递「HTTP 控制面人类主权调用」标识（仍遵守密级与 `untrustedInput` 约束，禁止把机密交付物误标为共享非密级），使明确请求的 `scope: 'shared'` 对非机密交付物真正生效或明确返回 409/422 拒绝理由，绝不静默 200 换目标。（代价：UI 若此前在历史已生效条目渲染过 dismiss 按钮需同步只允许 revert。）
- **方案 B**：若禁止将专席交付物直接写入共享知识库，则当 `input.scope === 'shared'` 被规则拒绝时显式返回 `{ ok: false, error: '...' }`（HTTP 403/409），而非静默回退到 `'seat'` 并返回 `ok: true`。（代价：保留专席隔离口径，避免静默撒谎。）

## 修好定义
- `growth-coordinator.ts` `resolveProposal` 在状态机入口强制单调转换（404 缺失、`confirm`/`dismiss` 仅允许 `pending`、`revert` 仅允许 `applied`，否则返 409），`growth-routes.ts` 正确透传 `res.statusCode`；
- HTTP 控制面 `ingest-deliverable` / `ingest-inbox` 显式传入 `principalInitiated: true`，使干净非密级专席交付物请求 `scope: 'shared'` 真入共享库（`cabinet-sealed` 交付物仍受 `confidentialContext: true` 挂起复核）；非主入口模型工具直调传 `scope: 'shared'` 显式返回 HTTP 403，绝不静默降级为 `'seat'` 返回 200；
- `tests/host/v6-slice2-growth-coordinator.spec.ts` 覆盖非法 FSM 409/404、HTTP 共享入库与模型 403 拒绝对照。

## 落地结果
- 已在 [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts) 与 [`growth-routes.ts`](../../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts) 合并落地方案 A+B（状态机单调守卫 + 控制面主权标识 + 模型侧 403 显式拒绝）；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui` 与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
