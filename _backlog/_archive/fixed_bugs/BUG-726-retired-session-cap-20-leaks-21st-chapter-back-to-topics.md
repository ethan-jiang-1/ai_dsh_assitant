---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-726：retiredSessionIds 只留 20 条 → 第 21 个轮转旧章重新漏回「分话题」

> 严重级别：P1（违反合同「轮转退场的席位旧章永不混入『分话题』」：被 `slice(-20)` 挤出的旧章因 classifySessionRole 回退成 primary-topic，重新出现在 primaryTopicSessionIds 与客户端 Topics）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round2-r1-archive-ownership.spec.ts` 7/7 绿 · 相关 host/core suite 65/65 绿 ｜ 去向：none

## 抓法

合同定向探索：v0.5.0 用 `boundSessionIds` 收录 `currentSessionId + retiredSessionIds` 来排除旧章（`state-and-seat.ts:378-382`），但 `retiredSessionIds` 的写点会 `.slice(-20)` 截断。构造 20 条 retired + 1 个旧章，调 `handleGetState` 看 21st 是否漏回。

## 现象与现场证据

- 读码 `src/core/roster/rotation.ts:310` 与 `:515`：`[...(seat.retiredSessionIds ?? []), oldSessionId].slice(-20)`；`src/core/roster/store.ts:357-358` 加载时也 `.slice(-20)`；`src/host/service.ts:684-703` 的 `classifySessionRole` 只查 `sessionSeatId`（重启后只填 currentSessionId），不认 retiredSessionIds。
- 实跑 `runtime/tmp/scratch/round2/archive-host/probe6-retired-cap.ts`：
  ```
  primaryTopicSessionIds includes 21st-old chapter? true
  primaryTopicSessionIds [ 'sess-old-seat-chapter-21' ]
  client isPrimaryTopicSession? true
  chief retired length 20
  ```
  （用 20 条 fake retired 模拟第 21 个旧章被挤出。）
- 该旧章是 `cabinet-general` + desk cwd 的 archived session → classifySessionRole 返回 primary-topic → 进 primaryTopicSessionIds → 客户端 `isPrimaryTopicSession` 为 true → 出现在「分话题」列表与归档抽屉。

## 根因（读码确认）

- 席位归属（sessionSeatId）是进程内 map，重启后只有 currentSessionId；持久化的 retiredSessionIds 是唯一线索，但它被截到 20 条。
- v0.5.0 的 boundSessionIds 修法只覆盖最近 20 个旧章，超过即漏。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/archive-host/probe6-retired-cap.ts`
2. 或最小化：造一个 cabinet-general/desk 的 archived 旧 session（不在 retiredSessionIds 里）→ `handleGetState` → 它在 primaryTopicSessionIds 中，客户端 isPrimaryTopicSession 为 true。

## 修复方案（候选，未选定）

- 方案 A：席位归属持久化（不依赖 20 条数组），例如在 seat 上保存 lastRetiredAt 之外的索引/在 session header 写归属标记（代价：数据迁移）。
- 方案 B：把 retired 上限提高或改为只用于展示、不用于归属判定（代价：manifest 体积增长）。
- 方案 C：classifySessionRole 对 archived + cabinet-general + desk 的会话不再直接判 primary-topic，需要显式标记（代价：要区分真正主题与旧章）。

## 修好定义

- 值域：retiredSessionIds 0 / 20 / 21+ 条（去重后）、重启后 `sessionSeatId` 只含 current → 第 21 个旧章仍 `bound-seat`，不进 `primaryTopicSessionIds`（`tests/host/round2-r1-archive-ownership.spec.ts` 的 `it('BUG-726 …')`）。
- 表示：同一 sessionId 在 `currentSessionId` 与 `retiredSessionIds` 的拼写同判；无 `.slice(-20)` 截断（rotation ×2 + store 载入）。
- 时序：第 21 次 rotation 后重启、再 `handleGetState` → 旧章不出现于 topics；`findSeatBySession` 仍认。
- 相反证据：`tests/core/roster-and-rotation.spec.ts` 无 20 上限断言（无相反合同）；`round1-s7-import-seat` 的「导入剥离 retiredSessionIds」保持不变。

## 修复落地（2026-12-21）

- 变更：`core/roster/rotation.ts` ×2 与 `core/roster/store.ts` 去掉 `retiredSessionIds` 的 `.slice(-20)` 截断；`reindexManifestSessions` 收录全部 retired 章。
- 回归：`tests/host/round2-r1-archive-ownership.spec.ts` → `it('BUG-726 retiredSessionIds beyond 20 are kept and the 21st chapter never returns to Topics')`（修前探针见本卡「抓法」的 pre-fix 输出）。
