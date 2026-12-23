---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-986：`executeDeskRelocation` 搬家时丢弃禁用席位的 `currentSessionId` 且未记入 `retiredSessionIds`

> 严重级别：P1（破坏 Round-2 BUG-726 归属不变量，历史旧章会话失去退役标记可能回退误归类为 `primary-topic`）｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Roster/Rotation）｜状态：排查中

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
