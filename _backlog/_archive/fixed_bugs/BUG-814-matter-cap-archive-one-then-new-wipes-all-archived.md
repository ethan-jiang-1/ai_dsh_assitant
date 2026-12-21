---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-814：达到 1000 活跃事项上限后按提示「先归档一件再新建」会把全部已归档事项删光

> 严重级别：P1（静默数据丢失：matters.json 里全部 archived 记录被 trimMatterRecords 丢弃；触发路径正是 BUG-740 修复后的 409 提示「请先归档已交卷事项后再新建」）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r6-*.spec.ts 31/31 绿（修前 24 红） ｜ 去向：none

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

## 修好定义

- **值域**：1000 active + 1 archived → 再新增 1 active（总数 1001）时 `trimMatterRecords` 保留最新 archived 且不裁 active；1000 active + 3 archived 只留 `updatedAt` 最新的 1 条；还有余量时（500 active + 600 archived）仍按 archived 预算裁到 1000。→ `tests/core/round4-r6-roster-matters.spec.ts` 的 `BUG-814 值域: trimming 1000 active + archived keeps the newest archived record`。
- **表示**：active 记录永不裁（1005 active 仍 1005），archived 是唯一被裁状态；cap 时至少给 archived 留 1 个槽位（`archivedBudget = max(1, max - active)`）。→ 同文件 `BUG-814 表示: active records are never trimmed; archived is the only trimmed state`。
- **时序**：save 1000 active → 改 1 条 archived 并 save（999 active + 1 archived）→ 按 409 文案新建 1 条 active → save → `loadMatters` 仍能看到该 archived（总长 1001）。→ 同文件 `BUG-814 时序: archive → open a new matter → save → load keeps the archived record`。
- **相反证据**：`tests/core/round2-r2-matter-trim-window.spec.ts`（BUG-730 按 `updatedAt` 留最新 archived、BUG-739 未来时间不续窗）与 `tests/host/round2-r2-open-matter-cap.spec.ts`（BUG-740 active 到 1000 拒绝新建、归档一件后可新建）继续绿；余量场景总量仍 ≤ 1000。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/roster/matters.ts` 的 `trimMatterRecords`：无 archived 时原样返回；`archivedBudget` 由 `max(0, max - activeCount)` 改为 `max(1, max - activeCount)`，给最新 archived 留一个硬槽位（active 满载时总数可为 max + 1，活跃上限语义不变）。
- 回归：`tests/core/round4-r6-roster-matters.spec.ts` 的 3 个 `BUG-814 …` it（修前全红 → 修后全绿）。修前 5 文件 24 红 / 7 绿（`runtime/tmp/scratch/round4/roster/r6-prefix-red.txt`），修后 31/31 绿；全量 core 57 files / 407 tests 绿，相邻 host 绿。
