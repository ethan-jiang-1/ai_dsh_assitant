---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-216：无独立目录交付物的 `delivered` 专项被静默降级为 `turned` 归入「办理中」，无法进入「已交卷」分桶

> 严重级别：P2（已交付且无需再确认的专项在看板上永远卡在「办理中」，「已交卷」分桶形同虚设）｜发现：2026-12-04（exploratory CDP 测试）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `pnpm check` + 实机 `dirty-seed` CDP 看板核验｜去向：none
> 可关闭：是

## 现象与现场证据

1. 在 `dirty-seed` 隔离实例中（[`probes/cdp/ux-walk-dirty-seed.mjs`](../../../probes/cdp/ux-walk-dirty-seed.mjs) 第 189–200 行），种子数据显式写入一条已交付专项：
   - `title: "华东渠道返点复盘"`, `status: "delivered"`, `deliverableDirs: []`, `deliverableState: "confirmed"`。
2. 服务启动后查询 `/api/cabinet.state`（`findings.json` `cornerA-buckets-vs-state`），该记录被改写为：
   - `status: "turned"`, `deliverableState: undefined`。
3. 左栏行动看板（`seed-01-lobby-dark.png`）因此将其归入 **`办理中`**（`dsha-board-group-active`，副标 `办理中`），而非预期的 **`已交卷`**（`dsha-board-group-done`）。

## 根因（读码确认）

- [`packages/cabinet-core/src/roster/matters.ts`](../../../packages/cabinet-core/src/roster/matters.ts) 第 201–207 行 `resolveDeliveredStatus(hasDeliverables, state)` 无条件写死 `if (!hasDeliverables) return 'turned'`；
- 宿主在刷新/同步专项状态时调用该方法，把原本显式标记为 `status: 'delivered'` 且无独立交付目录（例如纯对话回复交卷或仅产单条纪要）的专项覆写降级成了 `'turned'`；
- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 第 61 行将 `matter.status === 'turned'` 归类进 `bucket: 'active'`（`办理中`），导致其永远无法进入 `bucket: 'done'`（`已交卷`）。

## 复现

1. 运行 `pnpm walk:dirty` 或以 `prepareDirtyWalkHome` 准备含 `mat-dirty-delivered`（`status: 'delivered', deliverableDirs: []`）的隔离实例。
2. 打开 Web 界面并请求 `/api/cabinet.state`。
3. 观察 `华东渠道返点复盘` 的 `status` 变为 `"turned"`，并在左栏出现在「办理中」而非「已交卷」。

## 修好定义

1. `resolveDeliveredStatus`（或调入端保留策略）仅在原记录非显式 `delivered` 且无交付目录时返回 `'turned'`；对显式 `status: 'delivered'` 且未声明 `draft`/`review` 的专项在 `reconcileActiveMatters` 与轮次同步中保持 `'delivered'`；
2. 存在 `draft`/`review` 交付目录时仍必须归入 `'pending_confirm'`（守住 BUG-109 防漂移红线）；
3. `tests/core/bug-109-114-contracts.spec.ts`、`tests/host/` 与 `pnpm walk:dirty` 验证 `mat-dirty-delivered` 稳居「已交卷」分桶。

## 验收证据

- [matters.ts](../../../packages/cabinet-core/src/roster/matters.ts) · [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts)：`resolveDeliveredStatus(hasDeliverables, state, currentStatus?)` 在 `currentStatus === 'delivered'` 且未声明 `draft`/`review` 时保持 `'delivered'`，同时继续拦截 `draft`/`review` 与普通对话轮次；
- [bug-109-114-contracts.spec.ts](../../../tests/core/bug-109-114-contracts.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) + 实机 `dirty-seed` CDP 确认 `mat-dirty-delivered` 稳居 `dsha-board-group-done`（「已交卷」）。

## 修复方案（已选定）

- **方案 A（区分「有交付目录的状态推导」与「已显式标记 `delivered` 的保持」）**：仅当专项存在待核验的 `deliverableDirs` 时按 README 合同推导 `pending_confirm` / `delivered`；若 `deliverableDirs` 为空但原记录已是 `delivered`（且 `deliverableState !== 'draft' && deliverableState !== 'review'`）则保留 `delivered`，不再强制降级为 `turned`。代价：需核对 [BUG-109](BUG-109-matter-status-delivery-contract.md) 相关单测，确保不破坏「文件写了 draft 却标 delivered」的防漂移约束。
- **方案 B（规定「已交卷」必须产出至少一个交付目录）**：维持 `resolveDeliveredStatus` 语义不变，但同步修正 `ux-walk-dirty-seed.mjs` 给 `mat-dirty-delivered` 挂真实已确认交付目录，并在提示词里明确无文档交付的专项不叫「已交卷」。代价：管理者在专项里通过纯文字得到最终结论后，左栏仍一直显示「办理中」，直到手动归档。
