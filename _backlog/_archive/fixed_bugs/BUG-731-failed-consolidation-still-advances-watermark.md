---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-731：归档巩固失败也先推进 lastReflectedCount 并清 idle timer → 该次反思机会丢失

> 严重级别：P2（归档触发巩固的 LLM 调用失败/超时后，watermark 已前进且 idle timer 被清，直到再有 ≥4 个新事件才会重试）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round2-r1-archive-ownership.spec.ts` 7/7 绿 · 相关 host/core suite 65/65 绿 ｜ 去向：none

## 抓法

时序轴探针：让 `llm.prepareCall` 抛错后 unarchive + 触发 `agent/status: idle`，观察 idle timer 是否被 arm；与从未归档的对照组比较。

## 现象与现场证据

- 读码 `src/host/brain-hooks.ts:773-780`：`clearIdleTimer(sid); lastReflectedCount.set(sid, agent.session.seq); consolidatingSids.add(sid)` 都在 `try` 的 LLM 调用之前；失败 catch 后直接 return EMPTY_CONSOLIDATION。idle 触发处 :927-945 用 `evCount - prevCount < MIN_EVENTS_FOR_REFLECTION` 早退。
- 实跑 `runtime/tmp/scratch/round2/archive-host/probe7-failed-reflection.log`：
  ```
  seq before archive 5
  after archive attempts= 1
  idle timers armed after unarchive: 0
  evCount = 5
  ```
  对照 `probe7b-control.log`：`control (never archived): idle timers armed = 1 seq= 5`。

## 根因（读码确认）

- 水位在调用成功之前就推进；失败不恢复旧值、不重新 arm idle timer。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/archive-host/probe7-failed-reflection.ts` 与 `probe7b-control.ts` 对照。
2. 最小化：agent seq=5，prepareCall 抛错 → `agent/status idle` → 无 timer（对照组有 1 个）。

## 修复方案（候选，未选定）

- 方案 A：成功（至少拿到有效 JSON）后再推进水位；失败回滚旧值/重新 arm timer。
- 方案 B：失败时保留一个退避重试定时器。
- 方案 C：显式归档失败路径做一次「下一次 idle 重试」标记。

## 修好定义

- 值域：LLM 抛错 / 超时 / 空输出 → watermark 不前进；成功 → 前进（`tests/host/round2-r1-archive-ownership.spec.ts` 的 `it('BUG-731 …')`）。
- 表示：不适用。
- 时序：失败后 `agent/status: idle` 仍能 arm idle timer 重试（与 BUG-729 共用 seq 门）；成功后同一 seq 不再重复巩固。
- 相反证据：idle 触发处的 `MIN_EVENTS_FOR_REFLECTION` 门保留；既有 archive 巩固测试仍绿。

## 修复落地（2026-12-21）

- 变更：同 BUG-729 的 watermark 改到 `await persistWork` 之后才 `lastReflectedCount.set(sid, seq)`；失败/超时后 idle 可重新 arm timer 重试。
- 回归：`tests/host/round2-r1-archive-ownership.spec.ts` → `it('BUG-731 failed consolidation does not advance the watermark and idle retry is armed')`（修前探针见本卡「抓法」的 pre-fix 输出）。
