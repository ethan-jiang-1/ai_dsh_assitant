---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-817：`mergePendingItems` 不封顶 20 项 → 保存 40 项，重启 `loadMatters` 截断掉刚保留的旧待决项

> 严重级别：P2（BUG-425「保留未答兄弟项」的合并在上一轮待决项与新一轮各 20 条时产出 40 条；pendingItemsOf 加载上限 20 把后 20 条（正是被保留的旧项）静默丢掉）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

边界值 + 时序：prev 20 条 + next 20 条 → mergePendingItems → saveMatters → loadMatters。

```
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-pending-merge-cap.ts
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-pending-merge-cap-roundtrip.ts
```

## 现象与现场证据

```
prev 20 next 20
merged 40 unique ids 40
after save+load = 20 | old items surviving = 0 | new = 20
```

- `core/roster/matters.ts:28`：`MAX_PENDING_ITEMS=20`；`:71-90` 的 `pendingItemsOf` 加载到 20 条即 break；`:441-475` 的 `mergePendingItems` 无上限（next 全部 add 后再 add previous）。
- `host/matter-coordinator.ts:543` 的 resolveMatterPendingItems 正是 mergePendingItems 的入口。
- 相反证据：`brain-and-verify.spec.ts` 的 BUG-425/426 用例只覆盖少量项（<20）；MAX_PENDING_ITEMS 在 extract 有断言但 merge 没有。

## 根因（读码确认）

- 上限只存在于 extract 与 load，merge 没有；merge 后 40 条写盘，重启 load 只留 next 的 20 条 → 保留的旧项全丢。

## 复现

1. 造 previous 20 条 `{id:'pi-prev-i', label:'待主人拍板：旧决策 i（预算/人数）', source:'deliverable'}`。
2. 造 20 条新 label 文本 → extractPendingItems([text]) 得 20。
3. `mergePendingItems(prev, next, false)` → 40 条。
4. 放入 Matter.pendingItems → saveMatters → loadMatters → 只有 20 条，旧 20 条 0 存活。

## 修复方案（候选，未选定）

- 方案 A：mergePendingItems 返回前 `slice(0, MAX_PENDING_ITEMS)`，优先 next（代价：仍会丢旧项但确定）。
- 方案 B：上限集中到 load 输入侧（load 不截断，UI 分页）（代价：上限语义变化）。
- 方案 C：merge 时对 previous 用同一配额（代价：要定义保留顺序）。
