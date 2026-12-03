---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-185：`POST /api/cabinet.matter`（`action: 'seen'`）误刷 `updatedAt`，导致后续 `reconcileActiveMatters` 吞掉待拍板项或永久卡死已确认专事的 `pendingQuestion`

> 严重级别：P1（专事状态机与待拍板队列损坏）｜发现：2026-12-03（Charter c2 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L1266-L1275) 处理已读回执 `action: 'seen'` 时同时改写了 `lastSeenAt: now` 与 `updatedAt: now`；而 [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L823-L831) 的 `reconcileActiveMatters` 把 `Date.parse(current.updatedAt) >= newestDeliverableAt` 当作「主人在交付物更新后已经答复」的判据。仅仅点开查看专事（`seen`）就会污染该时间戳，造成新交付物的 `## 待主人拍板` 被静默吞掉，或旧待拍板气泡在交付物定稿后仍永久滞留。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c2/repro-batch1.ts`（`TEST 5`）与 `runtime/tmp/explore-c2/repro-batch2.ts`（`TEST C`）：

```sh
TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore-c2/repro-batch1.ts
TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore-c2/repro-batch2.ts
```

实际输出：

```text
=== TEST 5: action=seen stamps updatedAt and suppresses pendingItems extraction ===
Matter after seen + reconcile: { status: 'pending_confirm', pendingItems: [] }

=== TEST C: action=seen freezes stale pendingItems on a now-confirmed (delivered) matter ===
Matter after seen + reconcile: {
  matterId: 'mtr-confirmed-seen',
  title: '终版方案',
  status: 'delivered',
  pendingQuestion: true,
  pendingItems: [ { id: 'pi-1', label: '旧的待拍板项', source: 'deliverable' } ],
  deliverableState: 'confirmed'
}
```

## 根因（读码确认）

1. [`cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L1273) 在 `action === 'seen'` 时执行 `host.commitMatter({ ...current, lastSeenAt: now, updatedAt: now })`，把仅代表“用户看过”的动作错记为专事状态推进时间 `updatedAt`。
2. [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L823-L831) 仅通过 `Date.parse(current.updatedAt) >= newestDeliverableAt` 计算 `answeredSinceDelivery`：
   - 若专席刚写出 `状态：for review` + `## 待主人拍板` 交付物，主人先点进专事触发 `seen`，随后 `reconcileActiveMatters` 误判 `answeredSinceDelivery = true`，导致 `pendingItems` 为 `[]`（场景 A）；
   - 若专事原本带有 `pendingQuestion: true` 与 `pendingItems: [pi-1]`，专席将其定稿为 `状态：confirmed` 后主人查看触发 `seen`，`reconcileActiveMatters` 把 `status` 升为 `delivered`，却因 `answeredSinceDelivery = true` 而保留旧的 `pendingQuestion: true` 与 `pendingItems` 不清零（场景 B）。

## 复现

1. （场景 A）专事交付目录写入 `状态：for review` 与 `## 待主人拍板` 条目（`mtime` 早于当前时间），在 `reconcileActiveMatters` 执行前调用 `POST /api/cabinet.matter` `{ action: 'seen', matterId }`，再调 `GET /api/cabinet.state`；观察 `status: 'pending_confirm'` 但 `pendingItems` 为空。
2. （场景 B）先让专事处于 `pending_confirm` 且含 `pendingItems: [pi-1]`、`pendingQuestion: true`；再将交付物改写为 `状态：confirmed` 并移除待拍板章节；调用 `seen` 后拉取 `GET /api/cabinet.state`，观察专事变为 `status: 'delivered'` 却依然带着 `pendingQuestion: true` 与旧 `pendingItems`。

## 修复方案（候选，未选定）

- **方案 A（`seen` 不改 `updatedAt` + 引入独立 `pendingAnsweredAt` 且 `confirmed` 强清旧待拍板）**：
  - `handleMatter` 的 `action === 'seen'` 只更新 `lastSeenAt`，不再覆写 `updatedAt`；
  - 在 `MatterRecord` / `answerMatterPendingItems` 中记录显式的 `pendingAnsweredAt`（而非复用也会被 `stampDeliverableDirs` / `touchMatterLastReply` 修改的 `updatedAt`），并在交付物已是 `'confirmed'`（`status: 'delivered'`）且文档中已无待拍板项时强制清空遗留 `pendingItems` / `pendingQuestion`。
  - **代价**：彻底解耦“已读回执 / 目录打标 / 主人拍板答复”三类语义，改动需同步检查 `matters.ts` 字段白名单与现有回归用例。
- **方案 B（仅移除 `action === 'seen'` 对 `updatedAt` 的改写，并在 `delivered` 时清空 `pendingItems`）**：
  - **代价**：改动极小，但 `stampDeliverableDirs` / `touchMatterLastReply` 等其他修改 `updatedAt` 的路径仍存在类似耦合隐患。

## 修好定义

1. 查看专事 `seen` 仅更新 `lastSeenAt`（保持 `updatedAt` 不变）；
2. 有更新待回答件时保留 `pendingItems` 与 `pendingQuestion`，已由合同态 `confirmed` 或 `delivered` 结束时清空过期待决列表。

## 验收证据

- [matters.ts](../../../packages/cabinet-core/src/roster/matters.ts) · [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts) · [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts): 增加 `pendingAnsweredAt`，`seen` 仅写 `lastSeenAt`，`reconcileActiveMatters` 在 `confirmed`/`delivered` 清空过期 `pendingItems`。
- [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts): 新增 BUG-185 `seen` 幂等性与已确认专事清理回归测试。
