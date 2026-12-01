---
status: 已修
severity: P2
opened: 2026-12-01
---

# BUG-121：gate 10 只扫 `.mjs`——`.sh` / `.ts` 硬编码 `/tmp/` 完全隐形

> 严重级别：P2（门禁有效性）｜发现：2026-12-01（自主审计 + 实测）｜状态：已修（授权：user 2026-12-01「把所有的bug都要修好」｜审查：agent — 探针 + vitest + 全门禁 ｜ 去向：none）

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

## 修好定义

- `pnpm probe:gates` 中 `gate-10-shell-硬编码临时根` 由 `expect: 'miss'` 升为 `'catch'`；
- `tests/checks/gate-sampling.test.mjs` 通过；
- `pnpm verify` 全绿。

## 修复结论

两层都要改，只改取样仍抓不到：

1. **取样**：`walk(..., ['.mjs'])` → `['.mjs', '.ts', '.sh', '.py', '.cjs', '.js']`。
2. **判据**（本卡原判断漏掉的一层）：检测正则原为 `['"]\/tmp\//`，要求 `/tmp/` 前带引号——那本是为了不误伤 `runtime/tmp/`。于是 shell 里最自然的裸写 `cp x /tmp/y` 即便被扫到也仍不报。改为 `(^|[^\w/])\/tmp\//m`：按「路径根」判定，`runtime/tmp/` 合法，裸写与带引号都命中。

补记：工具自身的夹具改为运行时拼出临时根，避免探针工具被它自己检验的那条规则判红。
