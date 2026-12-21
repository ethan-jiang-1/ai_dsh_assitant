---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-814：达到 1000 活跃事项上限后按提示「先归档一件再新建」会把全部已归档事项删光

> 严重级别：P1（静默数据丢失：matters.json 里全部 archived 记录被 trimMatterRecords 丢弃；触发路径正是 BUG-740 修复后的 409 提示「请先归档已交卷事项后再新建」）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

边界值 + 时序：1000 active → 归档 1 → openMatter 新建 → save 触发 trim；读回 loadMatters。

```
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-matter-cap-archive-loss.ts
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-matter-cap-archive-loss-roundtrip.ts
```

## 现象与现场证据

```
after archiving one: total 1000 active 999
after opening new matter: before trim total 1001 archived 1
after trim: total 1000 archived 0 the archived mtr-0 kept? false
```

- `core/roster/matters.ts:148-162`：`archivedBudget = max(0, 1000 - 1000) = 0` → `return matters.filter(m => m.status !== 'archived')`，archived 全清。
- `host/matter-coordinator.ts:840-845` 的 409 文案教用户「先归档已交卷事项后再新建」。
- 相反证据：`tests/host/round2-r2-open-matter-cap.spec.ts` 恰好断言「archived 一条后 openMatter 成功」但没有检查归档记录仍存在；`round2-r2-matter-trim-window.spec.ts` 只测 1001 archived→1000。

## 根因（读码确认）

- BUG-740 只加了 openMatter 的 activeCount 门槛；active=999 时放行新建后 active 回到 1000、总数 1001，archivedBudget 归 0 把所有 archived 清空。

## 复现

1. `saveMatters(dir, 1000 条 active)`。
2. 其中 1 条改为 `status:'archived'` 后 save（999 active + 1 archived）。
3. 调 `openMatter`（activeCount 999 < 1000 通过）→ commit 新 active → save → `loadMatters` 只剩 1000 active、archived 0。
4. 直接 `trimMatterRecords([...999 active, 1 archived, 1 active])` → 只剩 active。

## 修复方案（候选，未选定）

- 方案 A：给 archived 留硬槽位（openMatter 门槛改成 activeCount >= MAX_MATTERS - 1，或 trim archivedBudget 至少 1）（代价：活跃上限实际 999）。
- 方案 B：trimMatterRecords 在 active 满载时仍按 updatedAt 保留最近 K 条 archived（代价：总数不再硬顶）。
- 方案 C：归档的 Matter 独立存 `matters-archive.json`，不受 MAX 裁剪（代价：数据模型改动最大）。
