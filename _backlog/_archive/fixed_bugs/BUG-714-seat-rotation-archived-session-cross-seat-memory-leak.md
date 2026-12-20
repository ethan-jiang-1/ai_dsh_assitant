---
status: 已修
severity: P0
opened: 2026-12-21
source: contract
---

# BUG-714：席位轮转归档的旧席会话被 classifySessionRole 判成 primary-topic，旧席私密对话被巩固进主理人 MEMORY.md

> 严重级别：P0（跨席机密记忆泄漏：cabinet-general 席位的私密会话被写进主理人 MEMORY.md）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round2-r1-archive-ownership.spec.ts` 7/7 绿 · 相关 host/core suite 65/65 绿 ｜ 去向：none

## 抓法

合同定向探索（v0.5.0 新事件路径）：`workspace/session-archived` → `consolidateArchivedTopic` 复用 `classifySessionRole`。用真 harness（`createRealCabinetHarness` + 默认蓝图）给 secretary 席写一条私密 `source.kind='user'` 消息，再 `rotateSeat('secretary')`，观察 `prepareCall` 次数与 `advisors/chief/MEMORY.md` 落盘。

## 现象与现场证据

- 读码：`src/host/roster-bridge.ts:160-162` 订阅 `workspace/session-archived`；`src/host/matter-coordinator.ts:1094-1105` 的 `consolidateArchivedTopic` 只以 `classifySessionRole(live) === 'primary-topic'` 为门；`src/host/service.ts:669-703` 的 bound-seat 判定只看 `sessionSeatId`（轮转后旧会话已不在其中）。
- 实跑 `runtime/tmp/scratch/round2/archive-host/probe3-secretary-rotate-leak.ts`：
  ```
  secretary sid sess-test-0002 preset cabinet-general classify-before bound-seat
  prepareCall count after secretary rotate = 2
  archived [ 'sess-test-0002' ]
  old secretary agent classify after = primary-topic
  chief MEMORY exists true true
  CHIEF MEMORY:
  - SECRETARY_MEDICAL_LEAK_TOKEN
  ```
  （`true true` = chief 与 secretary 的 MEMORY.md 都含该私密 token：rotation 自身巩固一次 + 新事件路径误分类巩固一次。）
- 对照 `runtime/tmp/scratch/round2/archive-host/probe2-rotate-consolidate.log`：`rotateSeat('chief')` 也 `prepareCall count after rotate = 2`，`old classify after = primary-topic`。
- 默认蓝图 `packs/executive-cabinet/advisors/secretary/seat.yaml:5` 的 preset 是 `cabinet-general`，默认安装即可中招。

## 根因（读码确认）

- v0.5.0 新事件路径用 `classifySessionRole` 判 role，而该函数不认 `retiredSessionIds`：rotation 在 archive 之前先 commitManifest 清掉旧会话的 sessionSeatId 映射，`classifySessionRole` 回落到「headerCwd===desk 且 preset==='cabinet-general' → primary-topic」。
- `consolidateSessionNow(live, primary, …)` 显式传 primary seat → prompt 带入旧席 transcript → `parseAndApplyConsolidation` 写进 `advisors/chief/MEMORY.md`。
- 同根另一路：`resolveEffectiveSeat` 对轮转旧章也返回 primary seat（`src/host/service.ts:735`）。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/archive-host/probe3-secretary-rotate-leak.ts`；或最小化：harness → `ensureSeatSession('secretary')` → 追加一条 `source.kind:'user'` 的 `user/message` → `roster.rotateSeat('secretary')` → 等 500ms。
2. 观察 `prepareCall count after secretary rotate = 2`、`old secretary agent classify after = primary-topic`。
3. 读 `<dataDir>/advisors/chief/MEMORY.md`：含 secretary 的私密 token。

## 修复方案（候选，未选定）

- 方案 A：`classifySessionRole` 把 `manifest.seats.some(s => s.retiredSessionIds?.includes(sid))` 判为 `bound-seat`（与 `state-and-seat.ts:378` 的 boundSessionIds 同源），同时修 classify 与 resolveEffectiveSeat 两路（代价：classifySessionRole 需读 manifest，热路径多一次 seats 扫描）。
- 方案 B：`consolidateArchivedTopic` 先用 state 路由同款 boundSessionIds（current+retired）排除；rotation 在 archive 前显式把旧会话归到正确 seat（代价：只堵此事件路径，其他 classify 消费者仍错）。
- 方案 C：rotation 归档前用正确 seat 巩固一次，并让 `workspace/session-archived` 对 seat-bound 会话直接跳过（代价：旧 seat 归属须保留到 archive 之后）。

## 修好定义

- 值域：`retiredSessionIds` 命中 / 未命中、seat 已删除 / disabled、`sid` 与 `rootSid` 两路；退役旧章一律 `bound-seat`，`consolidateArchivedTopic` 对其 early-return，不再回落 primary-topic。`tests/host/round2-r1-archive-ownership.spec.ts` 的 `it('BUG-714 …')`。
- 表示：退役 sessionId 与 currentSessionId 同形、同判；判定不依赖 `sessionSeatId` 内存映射（重启后由 manifest reindex 出同一结果）。
- 时序：rotation（commitManifest → archive event）立即路径与重启后路径都不把旧席对话写进主理人 MEMORY；onBeforeRotate 的正确 seat 巩固仍发生 1 次。
- 相反证据：现有 `tests/host/ifc-taint-hardening.spec.ts` 的 live primary-topic 归档巩固（1 次）仍绿；`tests/host/round1-s3-taint.spec.ts` 的 retired id 边界（findSeatBySession）仍绿；不放松 `consolidateArchivedTopic` 的 primary-topic 门。

## 修复落地（2026-12-21）

- 变更：`service.ts` 的 `reindexManifestSessions` 把 `retiredSessionIds` 也映回 seat，`classifySessionRole`/`resolveEffectiveSeat` 加 `retiredSeatIdOf` 兜底；`consolidateArchivedTopic` 不再把退役旧章当 primary-topic。
- 回归：`tests/host/round2-r1-archive-ownership.spec.ts` → `it('BUG-714 retired seat chapter is bound-seat and never consolidated into primary memory')`（修前探针见本卡「抓法」的 pre-fix 输出）。
