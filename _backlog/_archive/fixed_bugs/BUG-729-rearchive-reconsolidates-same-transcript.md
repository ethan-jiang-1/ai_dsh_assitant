---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-729：archive→unarchive→archive 每次都重新全量巩固同一 transcript（去重只有并发窗口）

> 严重级别：P1（合同写「去重」但只有 `consolidatingSids` 并发去重：同一会话反复归档每次都会再调一次 LLM 并把同一批记忆再写一遍，重复条目/浪费）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round2-r1-archive-ownership.spec.ts` 7/7 绿 · 相关 host/core suite 65/65 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `consolidateSessionNow` 的 `consolidatingSids` 只在并发窗口内去重，archive 路径不看 `lastReflectedCount`；实跑同一 matter 的 archive → unarchive → archive → archive 三次。

## 现象与现场证据

- 读码 `src/host/brain-hooks.ts:773-780`：入口只有 `if (consolidatingSids.has(sid)) return EMPTY_CONSOLIDATION`；`lastReflectedCount` 只在 idle 触发路径被比较（:927-945），archive 路径（`matter-coordinator.ts:1103` 直接调）不看。
- 实跑 `runtime/tmp/scratch/round2/archive-host/probe4-rearchive.log`：
  ```
  after first archive prepareCall= 1
  after unarchive+rearchive prepareCall= 2
  after third archive prepareCall= 3
  ```
- 现有测试只覆盖「两次同步事件 → 1 次 prepareCall」（并发去重），未覆盖重新归档。

## 根因（读码确认）

- 去重维度只有「同一时刻是否在跑」，没有「该 session.seq 是否已巩固过」的持久/内存水位。
- archive 事件路径绕过 `lastReflectedCount` 门。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/archive-host/probe4-rearchive.ts`
2. 或最小化：commitMatter → `closeAndArchiveMatter` → `reopenMatter` → 再 `closeAndArchiveMatter`，每步等巩固完成，`llm.prepareCall` 计数 1→2。

## 修复方案（候选，未选定）

- 方案 A：archive 路径先比 `lastReflectedCount.get(sid) === agent.session.seq` 则跳过（代价：内存水位重启即失，重启后仍可能重复）。
- 方案 B：持久化已巩固 seq（存到 taint/state 文件或 session 事件）（代价：多一份状态）。
- 方案 C：只在有新 human 消息（seq 超过水位）时触发（代价：同上）。

## 修好定义

- 值域：`agent.session.seq` 相同 / 不同 / undefined→0；transcript 空；显式 seat 与自动 seat 两路（`tests/host/round2-r1-archive-ownership.spec.ts` 的 `it('BUG-729 …')`）。
- 表示：不适用（seq 数值同判）。
- 时序：archive → unarchive → archive（seq 不变）只 1 次 prepareCall；seq 增长后可再次巩固；并发两次事件仍 1 次。
- 相反证据：既有「两次同步事件只 1 次 prepareCall」测试仍绿；idle 路径的 seq 比较语义（`MIN_EVENTS_FOR_REFLECTION`）保留。

## 修复落地（2026-12-21）

- 变更：`brain-hooks.ts` 的 `consolidateSessionNow` 以 `lastReflectedCount.get(sid) === agent.session.seq` 作 seq 门（同 seq 不再重复巩固），成功落盘后才推进 watermark；idle 触发处不再提前写 watermark。
- 回归：`tests/host/round2-r1-archive-ownership.spec.ts` → `it('BUG-729 archive-unarchive-archive consolidates only once per seq')`（修前探针见本卡「抓法」的 pre-fix 输出）。
