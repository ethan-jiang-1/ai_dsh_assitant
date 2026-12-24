---
status: 排查中
severity: P1
opened: 2026-12-25
source: gate
classes: [M1, M4]
---

# BUG-1016：fail-open 棘轮只认显式 `else`/三元，`if (kind === 'ok') return value` 后接空 `return` 的常见形状完全漏检

> 严重级别：P1（R7 后新装的 M4 fail-open 棘轮号称锁住损坏账本折叠；最常见的早期 return 形状 0 命中，活体 `dream-coordinator` staging 折叠因此不受守卫）｜发现：2026-12-25（Round-8 对抗审计 · r8-gate-meta）｜状态：排查中

## 抓法
把 5 个 `ReadResult` 折叠形状喂 `collectFailOpenCollapses`：显式 `else`、早期 `return`、`==`、解构 `kind`、`? value : ([] as T)`；对照命中数。再用 `collectFailOpenCollapses` 扫 `dream-coordinator.ts` 的 `findResumableStagedRun`。

## 现象与现场证据
- `node --import tsx/esm runtime/tmp/scratch/round8/r8-gate-meta/probe-failopen-1.ts` 只输出 1 个 hit（唯一带显式 `else` 的 `g()`，line 7）；第 2-4 行的

  ```ts
  if (r.kind === 'ok') return r.value
  return []
  ```

  、`==`、解构 `kind`、`([] as number[])` 全部 0 命中。
- 活体形状（`packages/dsh-smart-assistant/src/host/dream-coordinator.ts:570-581`）：

  ```ts
  for (const run of listDreamRuns(this.host.dataDir)) {
    ...
    const staged = loadDreamStaging(this.host.dataDir, run.runId)
    if (staged.kind === 'ok') {
      return { run, plan: staged.value }
    }
  }
  return undefined
  ```

  `loadDreamStaging` 对损坏/不可读/逃逸的 staging 返回 `corrupt`/`unreadable`/`escaped`（`core/dream/schema.ts:373-382`），这里直接继续循环并最终 `return undefined` → `requestDream`（`dream-coordinator.ts:265`）当作「没有可恢复运行」继续开新 run。`collectFailOpenCollapses` 对该文件返回的命中不含 575-580 行。

## 根因（读码确认）
`testsReadResultOk` 对 `kind === 'ok'` 返回 `'ok'` 时，`collectFailOpenCollapses`（`checks/gates/architecture-boundary.ts:1205-1226`）只检查 `node.elseStatement`；`if (kind === 'ok') return ...` 没有 else 就什么都不看。失败路径恰好在 if 之后（fall-through）。`==`/`!=` 与解构 `const { kind } = r` 也都没进 `kindComparison`/`isKindPropertyAccess`。

## 复现
1. `node --import tsx/esm runtime/tmp/scratch/round8/r8-gate-meta/probe-failopen-1.ts` → 只有 1 个 hit（line 7）。
2. 把该 `f()` 改成 `if (r.kind === 'ok') { return r.value } else { return [] }` → 命中 2 个。
3. `collectFailOpenCollapses(readPackageSources(), ...)` 对 `dream-coordinator.ts:575` 无命中。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `collectFailOpenCollapses` 的 IfStatement 分支里，当 `sense === 'ok'` 且没有 else 时，检查 `node.thenStatement` 是否必然 return/throw（then 是 ReturnStatement 或 Block 的最后语句是 Return/Throw）；若必然退出，就把同一 Block 中该 if 之后的语句当 failure 分支调用 `returnedEmptiesInStatement`。同时把 `==`/`!=` 与解构 kind 纳入 `kindComparison`/`isKindPropertyAccess`。代价：约 20 行 + 负例，需防误报。
- 方案 B：不扩 AST 规则，改为「所有 return 空值前若最近一次 ReadResult 判定为 ok，则要求 directive」的数据流分析。代价：高，需要作用域/控制流，容易误报。
- 方案 C：只在 `tests/checks` 的负例里补形状，不动实现。代价：不解决假绿，不推荐。
