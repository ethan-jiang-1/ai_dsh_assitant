---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-896：TaintTracker 200 条驱逐静默抹除活跃根会话污点，且 session-taint.json 损坏时 fail-open 返回空 Map

> 严重级别：P1（污点持久化失效 / 污点洗白）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

## 抓法
读码审计 `src/core/ifc/taint.ts:86-119,154,203-218` 并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `src/core/ifc/taint.ts:86-97`（`readPersistedTaint`）在 `JSON.parse` 抛错时直接返回空 `Map`，重启/HMR 后全仓会话污点归零。
- 源码 `taint.ts:203-218`（`snapshot`）按 `updatedAt` 截取前 `maxPersistedSessions = 200` 条，且 `mark()`（`:154`）在 `!changed` 时不刷新 `updatedAt`。
- 实跑探针输出：`P_TAINT: {"corruptLoaded":{"untrustedInput":false,"confidentialRead":false,"untrustedSources":[],"confidentialSources":[]},"rootOldAfterEvict":false}`。

## 根因（读码确认）
- 安全状态（污点）与普通缓存一样采用有界 LRU 静默淘汰与吞错回空，使新建大量临时/子会话或文件损坏即可洗白活跃根会话的 `confidentialRead` / `untrustedInput` 污点。

## 复现
1. 写入损坏内容 `{corrupt json` 到 `session-taint.json` 后构造 `new TaintTracker({ path })`，确认 `effective("any")` 为全 `false`。
2. 构造 `maxSessions: 2` 的 `TaintTracker`，依次标记 `root-old`（机密）、`child-1`、`child-2`，重新加载后 `root-old` 的 `confidentialRead` 变为 `false`。

## 修复方案（候选，未选定）
- 方案 A：将活跃根会话/未归档专事会话从淘汰队列豁免（或仅淘汰已归档/超过保留期的会话并记录告警），且对损坏的 `session-taint.json` fail-closed（隔离备份并默认对既有会话保守置污点/显式告警）（代价：需传入活跃会话集合或由宿主协调）。
- 方案 B：仅把 `maxPersistedSessions` 调大到 10000（代价：不解决根本淘汰语义与损坏 fail-open）。
