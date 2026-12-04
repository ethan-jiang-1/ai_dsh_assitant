---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-222：`reopenMatter` 将无交付物归档专项错置为 `status: 'active'` 且永久卡死「办理中」

> 严重级别：P1（点击已归档的纯对话/无文件定稿专项恢复办理后，左栏永久显示「办理中」旋转态，既不能自愈也不反映真实状态）｜发现：2026-12-04（读码确认状态机缺陷）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore2.mjs` 对真实 DSH 会话专项 `mtr-1d8e6049-d`「纯对话专项」执行归档再重开）：
   - 归档前专项顶栏显示 `beforeArchHeader: "对话中"`（无交付物）；
   - 点击「✓ 办完归档」后在左栏「已归档」再次点击该专项恢复办理，实测返回 `{"beforeArchHeader":"对话中","statusAfterReopen":"active","boardTxt":"纯对话专项（用于测归档重开与快捷键）办理中"}`，真实状态已被写为 `active` 并永久停留在「办理中」。
2. 核对 [`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2140-L2158) 的 `reopenMatter` 实现：
   ```ts
   const baseStatus: MatterStatus = (current.pendingItems?.length ?? 0) > 0 || current.pendingQuestion === true
     ? 'pending_confirm'
     : hasDeliverables
       ? resolveDeliveredStatus(hasDeliverables, inspected?.state, 'active')
       : 'active'
   ```
2. 当一个专项没有正式交付目录（`hasDeliverables === false`）且无待拍板项（例如按 BUG-216 修复的「纯文字定稿 `delivered` 专项」或普通对话 `turned` 专项）被归档后再恢复时，`reopenMatter` 无条件将其 `baseStatus` 设为 `'active'`（而非 `'turned'` 或还原归档前定稿态）。
3. 核对 [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L817-L823) 的 `reconcileActiveMatters` 与 [`action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts#L61-L65)：
   - `reconcileActiveMatters` 明确写死 `!hasDeliverables && (current.status === 'active' || current.status === 'pending_confirm') ? current.status : derived`，因此刷新状态时**永远保留 `'active'`**，不会纠偏回 `'turned'`；
   - `action-board.ts` 对 `matter.status === 'active'` 一律归入「办理中」并显示旋转中的 `ongoing` 圆点（即使后台没有任何派单或会话轮次在运行）。

## 根因（读码确认）

- `reopenMatter` 在 `!hasDeliverables` 分支硬编码回退 `'active'`，混淆了「新建启动中的活跃派单」与「已静止的历史会话恢复」；且 `MatterRecord` 归档时未记录归档前状态（如 `delivered` vs `turned`），导致恢复后既丢失纯文字 `delivered` 态又在 `reconcileActiveMatters` 保护下永久锁死在 `'active'`。

## 复现

1. 打开一个无交付文件目录的纯对话专项（`turned` 或纯文字定稿 `delivered`，具备真实 DSH 会话）。
2. 点击顶栏「✓ 办完归档」，在左栏展开「已归档」并再次点击该专项触发恢复办理。
3. 观察左栏看板与 `GET /api/cabinet.state`：在无任何运行任务的情况下，该专项归入「办理中」并持续显示「办理中」动态点，刷新页面后依然不恢复。

## 修复方案（候选，未选定）

- **方案 A**：在 `reopenMatter` 中当 `!hasDeliverables` 且无运行中派单时，若 `current.deliverableState === 'confirmed'`（或记录了归档前终态）则恢复 `'delivered'`，否则恢复 `'turned'` 而非 `'active'`（代价：归档时若想区分纯文字 `delivered` 与 `turned`，需在 `MatterRecord` 可选保留 `archivedFromStatus` 或依赖 `deliverableState`）。
- **方案 B**：仅在 `reopenMatter` 将 `!hasDeliverables` 统一恢复为 `'turned'`，同时在 `reconcileActiveMatters` 中当 `!hasDeliverables && current.status === 'active'` 且无运行派单/活跃轮次时自动纠偏回 `'turned'`（代价：无需改动 `MatterRecord` schema，但纯文字 `delivered` 专项归档恢复后会回到「办理中/对话中」而非「已交卷」）。

## 修好定义

- `closeAndArchiveMatter` 记录 `archivedFromStatus`，`reopenMatter` 对无交付物专事按 `archivedFromStatus === 'delivered' || deliverableState === 'confirmed'` 恢复 `'delivered'`，否则恢复 `'turned'`（若有运行中派单再由 `computeMatterStatus` 升为 `'active'`）。
- 回归测试证明：无交付物 `turned` 与纯文字 `delivered` 专事归档后再重开分别恢复对应状态，不卡死 `'active'`。

## 验收证据

- [matters.ts](../../../packages/cabinet-core/src/roster/matters.ts)、[roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 与 [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)：`archivedFromStatus` 记归档前状态，`reopenMatter` 据合同恢复 `delivered` / `turned` / `pending_confirm` 并同步解档原生会话。
