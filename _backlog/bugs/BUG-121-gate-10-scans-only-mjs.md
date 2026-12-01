---
status: 排查中
severity: P2
opened: 2026-12-01
---

# BUG-121：gate 10 只扫 `.mjs`——`.sh` / `.ts` 硬编码 `/tmp/` 完全隐形

> 严重级别：P2（门禁有效性）｜发现：2026-12-01（自主审计 + 实测）｜状态：排查中

硬规则 9 的措辞是「所有**脚本、夹具与 scratch 产物**一律落 `runtime/tmp/`」，约束对象远大于一种扩展名。gate 10 只认识 `.mjs`。

## 现象与现场证据

把一行 `cp x /tmp/evidence` 写成 `tools/maintenance/__probe.sh`，`node checks/verify/run.mjs --fast` 输出 `ok gate 10`，`RC=0`。

## 根因（读码确认）

[`checks/verify/run.mjs:199`](../../checks/verify/run.mjs#L199)：

```js
scratchPathProblems(readFileObjs(MAINTENANCE_SCAN_ROOTS.flatMap(root => walk(join(repoRoot, root), ['.mjs']))))
```

取样只走 `['.mjs']`。同仓的 `tools/dev/*.sh`、`checks/**` 里的 shell 与 TS 工具全部在扫描面之外。

## 复现

1. 在 `tools/maintenance/` 放一个 `probe.sh`，正文 `cp x /tmp/evidence`；
2. `node checks/verify/run.mjs --fast` → `ok gate 10`；
3. 把同一行写进任意 `.mjs` 再跑 → gate 10 红（证明差别只在扩展名）。

## 修复方案（候选，未选定）

扩展名集合改为 `['.mjs', '.ts', '.sh', '.py', '.js', '.cjs']`，并为「哪些目录算维护面」补一条显式清单（`MAINTENANCE_SCAN_ROOTS` 目前只覆盖部分目录，与扩展名是同一层的取样问题）。

与 [BUG-123](BUG-123-gate-sampling-layer-has-no-negative-controls.md) 同源：正确性取决于取样，而取样层没有负例。
