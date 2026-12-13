---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-648：`relocateDeskDir` 仅检查已加载进内存的活跃专事，重启后未加载的在办专事仍会被工作台“搬家”甩在旧目录

> 严重级别：P1（生命周期不一致：重开进程后存在活跃未归档专事时，「工作台搬家」错误放行并将工作台迁移至新目录，导致旧专事继续绑定旧工作台路径）｜发现：2026-12-13（E2E 实测）｜状态：已修 ｜ 去向：none ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- [`seat-lifecycle.ts`](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts#L592-L596) 在执行工作台搬家前置检查时写为：
  ```ts
  const liveMatters = host.getMatters().filter(m => m.status !== 'archived'
    && this.ctx.agents.get(SessionId(m.sessionId)) !== undefined)
  if (liveMatters.length > 0) {
    throw new Error(...)
  }
  ```
- 由于专事会话在服务重启后呈懒加载状态（未点开或未发生新一轮对话前不会出现在 `ctx.agents` 内存列表中），凡重启后尚未激活的 `status: 'active' | 'pending_confirm' | 'delivered'` 未归档专事都会被上述 `.filter` 静默跳过。
- 运行 `probe-host-coordinators-and-routes.ts` 实测（向 `matters.json` 写入一条 `status: 'active'` 但 `sessionId` 未加载进 `ctx.agents` 的冷态专事 `'mtr-cold-1'`，随后请求 `POST /api/cabinet.desk { action: 'relocate', deskDir: newDesk }`）：
  - HTTP 返回 **`200 { ok: true }`**；
  - `host.deskDir` 切换为 `relocated-desk`，而 `mtr-cold-1` 仍保持 **`status: "active"`** 且其 DSH native workspace 仍指在搬家前旧工作台路径下。

## 根因（读码确认）

- [`seat-lifecycle.ts`](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts#L592-L596) 用内存活跃 agent 存在性（`ctx.agents.get(...) !== undefined`）来过滤 `host.getMatters()`，误把“未热加载进内存”等同于“无须等待办完或归档”。

## 复现

1. 创建一条 `status: 'active'` 专事并重启服务（或在宿主状态中保持一条 `status !== 'archived'` 且其 `sessionId` 尚未被 `resolveAgent` 加载进 `ctx.agents` 的专事）。
2. 请求 `POST /api/cabinet.desk`（`action: 'relocate'`，指向新的合法洁净目录）。
3. 观察接口直接返回 200 完成搬家，未按守卫文案拦截要求先归档/办完在办专事。

## 修复方案（候选，未选定）

- **方案 A**：在 `seat-lifecycle.ts` 中直接阻断所有 `m.status !== 'archived'`（且可对照 `workspaceRegistry.archivedSessionIds` 确认未被外部原生归档）的非归档专事，无论其会话是否已热加载入 `ctx.agents`。（代价：干净清晰，符合提示文案「请先办完归档或等待完成后再搬家」。）
- **方案 B**：若允许搬家时顺带无损迁出冷态专事，则在搬家事务内对未归档专事一并执行跨工作台轮转/重绑或要求显式 `archiveAllFirst`。（代价：改造面大，且需要处理未加载专事正在进行的工具产物目录引用。）

## 修好定义
- `relocateDeskDir` 搬家前调用 `reconcileActiveMatters()` 刷新原生归档同步，并阻止**所有** `m.status !== 'archived'` 且未被原生归档的活跃专事（含进程重启后未加载进 `ctx.agents` 的冷态专事）；
- `tests/host/cabinet-service-contracts.spec.ts` 覆盖冷态未加载活跃专事拒绝搬家及归档后放行对照。

## 落地结果
- 已在 [`seat-lifecycle.ts`](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) 落地方案 A；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui` 与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
