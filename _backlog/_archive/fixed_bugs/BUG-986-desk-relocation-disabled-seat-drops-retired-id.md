---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-986：`executeDeskRelocation` 搬家时丢弃禁用席位的 `currentSessionId` 且未记入 `retiredSessionIds`

> 严重级别：P1（破坏 Round-2 BUG-726 归属不变量，历史旧章会话失去退役标记可能回退误归类为 `primary-topic`）｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Roster/Rotation）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（bcc67cdc）检出 7 项问题并已全部原地修绿（135/135 + tsc）｜去向：none

## 抓法
`executeDeskRelocation` 分支奇偶审计 + `pnpm exec tsx -e` 探针 `PROBE I`。

## 现象与现场证据
- 禁用席 `dis` 原持 `currentSessionId: 's-disabled-old'`，执行 `executeDeskRelocation` 后变成 `{ id: 'dis', ..., disabled: true }`，`currentSessionId` 与 `retiredSessionIds` 双双丢失（对比活跃席在 520 行正常追加 `retiredSessionIds`）。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/roster/rotation.ts:523-526`（以及 `activeSeats.length === 0` 早退分支 387-396 行）直接解构删除 `currentSessionId` 而未将其追加到 `retiredSessionIds`。

## 复现
1. 构造含 1 个活跃席与 1 个 `disabled: true` 且带 `currentSessionId: 's-disabled-old'` 的席位清单。
2. 调用 `executeDeskRelocation(ports, { manifest, targetDeskDir })`。
3. 检查提交后的清单，`'s-disabled-old'` 从两字段同时消失。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `executeDeskRelocation` 两处禁用席分支均将 `seat.currentSessionId` 追加到 `retiredSessionIds`。（代价：两行对齐修复。）
- 方案 B：抽共享 `retireSeatSession(seat)` 供 `executeSeatRotation` 与搬家两分支复用。（代价：根除未来分支漂移。）
## 修好定义
- 值域：`executeDeskRelocation` 的 `activeSeats.length === 0` 早退分支与主提交分支均将禁用席 `currentSessionId` 记入 `retiredSessionIds`（`tests/core/roster-and-rotation.spec.ts` BUG-986）。
- 表示：活跃席与禁用席搬家路径统一去重 `retiredSessionIds`。
- 时序：搬家后不丢失旧章归属标记。
- 相反证据：恢复 BUG-726 退役归属不变量。
