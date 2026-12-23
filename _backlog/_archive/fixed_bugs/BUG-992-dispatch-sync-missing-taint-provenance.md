---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-992：`settleSyncDispatchRecord()` 未更新 `taintProvenance`，同步 `cabinet_ask(wait: true)` 染污后仍落盘 `'local-trusted'`

> 严重级别：P1（RE-51 双投影失步：同步派单与异步派单在 `dispatches.json` 上的来源信任标记矛盾，失真审计溯源）｜发现：2026-12-23（Round-7 对抗审计 · Squad 4 · Host/Dispatch）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（9f82a5fa）检出 5 项问题并已全部原地修绿（oxlint 零警告 + 5 文件 54/54）｜去向：none

## 抓法
逐字段对比 `settleAsyncDispatch`（539-552 行）与 `settleSyncDispatchRecord`（1507-1527 行）+ 实跑 `PROBE5_SYNC_TAINT_PROVENANCE`。

## 现象与现场证据
- 探针输出：`PROBE5_SYNC_TAINT_PROVENANCE: {"persistedTaintProvenance":"local-trusted"}`——即使 `host.taint.effective('res-s1').untrustedInput === true` 且 `toPreset === 'cabinet-general'`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:1507-1527` 在同步派单完成时未重新依据目标席位预设与运行期污点计算 `taintProvenance`（不同于异步结算路径）。

## 复现
1. 调用 `cabinet_ask({ to: 'general-specialist', wait: true, ... })` 并让专席读取 `external-untrusted` 文件。
2. 检查 `dispatches.json` / `dc.getDispatches()` 中该记录。
3. `taintProvenance` 仍为 `'local-trusted'` 而非 `'web-tainted'`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：同步结算对齐 `settleAsyncDispatch()` 重算 `tainted` 与 `taintProvenance`（及 `toPreset`）。（代价：极小修改。）
- 方案 B：提取共享 `buildSettledDispatchFields()` 供同步/异步两条路径共用。（代价：永久杜绝双路径漂移。）

## 修好定义
- 值域：同步 `cabinet_ask(wait: true)` 经 `settleSyncDispatchRecord()` 结算时按单调原则写回 `toPreset` 与 `taintProvenance`（`tests/host/coordinator-failure-matrix.spec.ts` BUG-992）。
- 表示：对齐 `settleAsyncDispatch` 投影（`record.taintProvenance === "web-tainted" || targetSeat?.preset === "cabinet-external" || host.taint.effective(sessionId).untrustedInput`）。
- 时序：落盘前计算并写入最终污点来源。
- 相反证据：未染污本地同步派单仍保持 `local-trusted`。
