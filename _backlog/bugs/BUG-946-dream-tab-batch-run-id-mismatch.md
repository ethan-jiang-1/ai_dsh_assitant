---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-946：dream-tab.tsx batchRunId 在仅有 optionalGrowth 时错指 lastRun.runId，批量忽略静默 0 命中却报成功

> 严重级别：P1（双投影分歧 / 错指轮次假成功）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
读码审计 `src/client/panels/dream-tab.tsx:199-203,370-377` 与 `src/host/dream-coordinator.ts:432-472`。

## 现象与现场证据
- 源码 `dream-tab.tsx:199-203`：`const batchRunId = optionalMemories[0]?.dreamRunId ?? details?.status.lastRun?.runId`（未检查 `optionalGrowth[0]?.dreamRunId`）。
- 当待决 `optionalGrowth` 来自轮次 A 而 `lastRun` 为空轮次 B 时，点击「全部忽略本轮」发送 `runId: B`，后端返回 `{ ok: true, dismissedCount: 0 }`，UI 仍弹绿色「已忽略本轮可选建议」。

## 根因（读码确认）
- 忽略了 `optionalGrowth` 所属轮次，且未按实际返回计数展示反馈。

## 复现
1. 构造轮次 A 的待决 `optionalGrowth`（零 `optionalMemories`），再让轮次 B 空跑完成。
2. 点击「全部忽略本轮」，确认 `dismissedCount: 0` 且弹出成功提示。

## 修复方案（候选，未选定）
- 方案 A：`batchRunId` 取 `optionalMemories[0]?.dreamRunId ?? optionalGrowth[0]?.dreamRunId ?? details?.status.lastRun?.runId`，并基于后端返回计数反馈（0 条时不弹成功 toast）（代价：极小）。
- 方案 B：若待决建议跨越多个 `dreamRunId`，改为按具体轮次分组提供批量操作（代价：UI 略增）。
