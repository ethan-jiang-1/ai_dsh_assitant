---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-734：每次不足额 CJK 查询都全量 listSessions + 最多 48 次 filterEvents（整日志 load）且不接 signal

> 严重级别：P1（普通 CJK 查询（hits<limit）都会触发全量 listSessions + 48 次 filterEvents；filterEvents 不接 signal，30s 超时下可把正常召回拖死；无预算、无取消）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：排查中

## 抓法

合同定向探索 + 计数探针：在真 harness 里 stub `sessionQuery` 的 searchSessions（1 条命中）、listSessions、filterEvents 并计数，执行一次 `session_recall(query='冷链', limit=5)`。

## 现象与现场证据

- 读码 `src/host/verify-tool.ts:174-175, 232-243`：`filterEvents(rec.header.id, [{ kind: 'type', values: […] }])` 只传两参（无 signal，接口无 exec 参数）；候选最多 48；循环只在候选之间查 `signal.aborted`；`listSessions(signal)` 传了 signal。
- 实跑 `runtime/tmp/scratch/round2/session-recall/repro-cost-and-window.ts`：
  ```
  [cost] hitCount= 1 listSessions= 1 filterEvents= 48 readTitleSnapshots= 2
  ```
  一次 `limit=5` 的查询：1 次 listSessions + 48 次 filterEvents（每次整日志 load）+ 2 次 readTitleSnapshots。
- 工具的 `timeoutMs: 30_000`（verify-tool 注册处）；`isConcurrencySafe: () => true` → 同一 agent 可并发多个 recall。

## 根因（读码确认）

- fallback 的候选窗 48 是固定常量，逐 session `filterEvents` 无 signal 参数、无预算、无早停；每个候选都会把整条日志 materialize 一遍。
- 每次 `hits.length < maxLimit` 的 CJK 查询都走这条路径（很常见）。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/session-recall/repro-cost-and-window.ts`（`[cost]` 段）
2. 或 stub 计数：searchSessions 1 命中 + listSessions 返回 48 个候选 + filterEvents 计数 → 计数 48。

## 修复方案（候选，未选定）

- 方案 A：按 `limit` 截候选窗（如 maxLimit×4），候选间早停并传 signal（代价：需 vendor filterEvents 支持 signal → 只能本仓侧做时间预算）。
- 方案 B：把「text 过滤」下推到 provider 层（`filterEvents` 之前先过滤）（代价：依赖 upstream 能力）。
- 方案 C：为 fallback 设独立预算（时间/候选数）+ 可取消 + 超时返回部分结果（代价：接口语义变化）。
