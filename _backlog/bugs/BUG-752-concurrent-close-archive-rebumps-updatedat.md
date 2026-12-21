---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-752：并发 `closeAndArchiveMatter` 两次都过 archived 守卫：await 后再 commit，第二次又把 updatedAt 刷新（BUG-728 残留）

> 严重级别：P1（BUG-728 的 `if (current.status === archived) return current` 在 await consolidateSessionNow 之前判，之后重新 `getMatterById` 再写 archived + updatedAt；并发两次调用都过守卫 → archived commits: 2）｜发现：2026-12-21（Round-3 对抗审计）｜状态：排查中

## 抓法

合同定向探索：对同一事项并发调用两次 `closeAndArchiveMatter`（模拟双标签页/原生归档与按钮归档竞争），记录两次 commit 与最终 updatedAt。探针：`runtime/tmp/scratch/round3/neighbor-audit/probe7-concurrent-close.ts`。

## 现象与现场证据

- 实跑 probe7：
  ```
  before updatedAt 2026-12-21T04:12:57.449Z
  commit archived # 1 updatedAt 2026-12-21T04:12:57.461Z
  commit archived # 2 updatedAt 2026-12-21T04:12:57.467Z
  archived commits: 2 after updatedAt 2026-12-21T04:12:57.467Z
  ```
- 读码 `host/matter-coordinator.ts:1033-1060`：1039 行 `if (current.status === 'archived') return current` → 1043-1047 `await this.brainHooks.consolidateSessionNow(...)` → 1052 `const latest = host.getMatterById(matterId) ?? current` → 1056-1060 `host.commitMatter({ ...latest, status: 'archived', updatedAt: nowIso() })`。await 之后没有再判 latest.status。
- 同理 `reopenMatter`（:1093 起）在 await unarchiveSession 后也是用 current 重新 commit。

## 根因（读码确认）

- BUG-728 只修了「顺序重入」；guard 与 commit 之间跨了 await（consolidateSessionNow / unarchiveSession），并发两个调用都能通过首次判断，随后都提交 `status:'archived', updatedAt: nowIso()`。
- 影响与 BUG-728 完全一致：归档后 updatedAt 被刷新 → 30 天续接窗口被重开。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round3/neighbor-audit/probe7-concurrent-close.ts`
2. 看 `archived commits: 2` 与 updatedAt 第二次被推进。
3. 最小读码：1039 的守卫 → 1043 await → 1052 重新读 latest（未再检查 status）→ 1058 commit。

## 修复方案（候选，未选定）

- 方案 A：在 await 之后、commit 之前重新读 latest 并再判 `if (latest.status === 'archived') return latest`（代价：小）。
- 方案 B：`host.commitMatter` 对 archived 状态做「不刷新 updatedAt」的合并守卫（与 BUG-750 的收口合并）。
- 方案 C：对同一 matterId 的 close 加 in-flight 锁/去重（代价：要新状态）。
