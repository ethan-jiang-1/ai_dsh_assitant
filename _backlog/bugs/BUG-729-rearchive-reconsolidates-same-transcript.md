---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-729：archive→unarchive→archive 每次都重新全量巩固同一 transcript（去重只有并发窗口）

> 严重级别：P1（合同写「去重」但只有 `consolidatingSids` 并发去重：同一会话反复归档每次都会再调一次 LLM 并把同一批记忆再写一遍，重复条目/浪费）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：排查中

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
