---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-973：`loadDreamSuppressions` 静默丢弃损坏 `expiresAt` 条目；`rebuildDreamStateFromDisk` 跳过损坏 `runs/*.json`；`isDreamStagingPlan` 缺元素校验

> 严重级别：P1（与 BUG-929 fail-closed 抑制保护及单调租约 `generation` 不变量直接冲突）｜发现：2026-12-23（Round-7 对抗审计 · Squad 2 · Dream）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（42c9d3c4）检出 6 项问题并已全部原地修绿（76/76 + 10/10）｜去向：none

## 抓法
RE-51 对比 `isOpKeySuppressed` vs `loadDreamSuppressions` 与 `pruneDreamRetention` vs `rebuildDreamStateFromDisk` + 实跑探针。

## 现象与现场证据
- `isOpKeySuppressed(raw): true`，但 `loadDreamSuppressions(nowIso) count: 0`；调用 `addDreamSuppression` 后损坏 `expiresAt: "NOT_A_DATE"` 的 `dk-abc` 被静默抹除。
- 存在损坏 `runs/run-corrupt.json` 时 `rebuildDreamStateFromDisk` 静默成功返回 `generation: 2`（无告警/拒写）。
- `loadDreamStaging` 对 `growthProposals: [null, { evil: 1 }], conflicts: ["not-an-object"]` 返回 `kind: 'ok'`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/dream/schema.ts:212-235,429-472,534-555`：`isSuppressionEntry` 未检查 `Number.isFinite(Date.parse(expiresAt))`；`rebuildDreamStateFromDisk` 使用静默忽略损坏文件的 `listDreamRuns`（未像 BUG-929 比对原始 `*.json` 文件数）；`isDreamStagingPlan` 只验 `Array.isArray`。

## 复现
1. 写入 `expiresAt: 'NOT_A_DATE'` 到 `suppressions.json`，调 `addDreamSuppression` → 原记录丢失。
2. 在 `runs/` 放入 `{broken json` 文件后调 `rebuildDreamStateFromDisk` → 静默重建成功。
3. 写入畸形数组元素到 `staging/run-bad.json` 后调 `loadDreamStaging` → 返回 `ok`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`isSuppressionEntry` 要求 `Number.isFinite(Date.parse(expiresAt))`（或保留 `NaN` 条目对齐 `isOpKeySuppressed`）；`rebuildDreamStateFromDisk` 比对原始 JSON 数量并 fail-closed；`isDreamStagingPlan` 校验数组元素结构。（代价：损坏数据会显式报错而非静默吞掉。）
- 方案 B：仅在 `loadDreamSuppressions` 将 `NaN` `expiresAt` 视为未过期保留。（代价：不阻断新写入，但遗留脏数据。）
## 修好定义
- 值域：非法 `expiresAt`（`NaN`）返回 `corrupt`；`isNewConflictInput` 限定 `targetFile` 为 `'USER.md' | 'shared/MEMORY.md'`；`isDreamStagingPlan` 复用 `isGrowthProposalRecord` 逐项校验（`tests/core/dream-guard-matrix.spec.ts` BUG-973）。
- 表示：兼容既有 `hunks?` 字段并校验其结构。
- 时序：`rebuildDreamStateFromDisk` 发现原始 `runs/*.json` 数与解析数不符时 fail-closed 抛错，`addDreamSuppression` 不覆写损坏抑制账本。
- 相反证据：对齐 BUG-929 fail-closed 合同，既有测试全绿。
