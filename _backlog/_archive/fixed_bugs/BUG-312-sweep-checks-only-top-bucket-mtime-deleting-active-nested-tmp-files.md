---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-312：`tools/maintenance/sweep.mjs` `planSweep` 只看目标根文件夹自身 `mtimeMs`，POSIX 下刚写入的深层子文件被 `pnpm sweep --apply` 误删

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（当父桶目录（如 `runtime/tmp/host`）建成超 60 分钟后，改写或新建嵌套子目录里的活跃暂存文件不会刷新外层目录 mtime 导致整桶被扫空）｜发现：2026-12-04（源码深度审计（`tools/maintenance/sweep.mjs`））｜状态：排查中

## 现象与现场证据

1. [sweep.mjs](../../../tools/maintenance/sweep.mjs#L183-L207) 仅以 `collectSweepTargets` 外层条目的 `stat.mtimeMs` 与 `cutoffMs` 比较决定 `min-age` 豁免，未像第 190 行 `treeBytes(path)` 那样统计子树内部最新修改时间 `maxMtimeMs`。

## 根因（读码确认）

- 把 POSIX 顶层目录 `mtime` 当作整棵子目录树的新鲜度指标。

## 复现

1. 让 `<root>/host` 目录创建超过 60 分钟（或回拨 mtime 120 分钟），再在 `<root>/host/nested/live.log` 写入并关闭文件。
2. 执行 `planSweep({ root, minAgeMinutes: 60, openPaths: [] })`：`<root>/host` 判定 `action: 'delete'` 直接抹掉刚写入的文件。

## 修复方案（候选，未选定）

- **方案 A**：让 `treeStats(path)`（合并既有 `treeBytes` 递归）同时汇总整棵子树内所有条目的最大 `mtimeMs`，只要子树内任一节点未过期即豁免删除。
- **方案 B**：对 `depth: 0` 根桶改为仅扫描其子目录/叶子而非整桶删根（代价：需评估与现有 bucket 深度策略兼容性）。

## 修好定义

- 按 Slice 1 根因修复基础设施、测试跑器、Eval、门禁、探针或发包链路，补齐互补反例并经 checks 门禁套验证通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 1）
- 关联验证套件：[tests/checks/](../../../tests/checks/README.md) · [checks/gates/](../../../checks/gates/shared.mjs) · [checks/test/run.mjs](../../../checks/test/run.mjs) · [checks/eval/](../../../checks/eval/lib/harness-adapter.mjs)
- 验证结果：`pnpm test:checks` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke`；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
