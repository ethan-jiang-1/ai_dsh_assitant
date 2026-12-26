---
status: 排查中
severity: P2
opened: 2026-12-26
source: audit
classes: [M1, M12]
---

# BUG-1096：`asset-discipline` 正则漏检 10 个中间含轮次/切片名测试文件与 `describe('BUG-NNN')`

> 严重级别：P2（`asset-discipline.baseline.json` 显示 0 债但实际仍有 10 个轮次/切片命名测试与 `BUG-NNN` 分组标题漏网）｜发现：2026-12-26（读码审计）｜状态：排查中

## 抓法
静态核对 [`checks/test/lanes.ts`](../../checks/test/lanes.ts) 中的 `assetDisciplineProblems` 实现与 `tests/` 全目录文件名及 `describe()` 标题（关联调研 [M3](../research/261226-shape-data-and-evals/261226-03-eval-hygiene-and-test-ruler.md)）。

## 最早可拦截层
- 层：—

## 现象与现场证据
- [`checks/test/asset-discipline.baseline.json`](../../checks/test/asset-discipline.baseline.json) 当前为 `{ "roundFiles": [], "bugTitledTests": {} }`，表面已清零。
- 但 [`checks/test/lanes.ts`](../../checks/test/lanes.ts) `:539` 的正则 `ROUND_NAMED = /(?:^|\/)round\d+-[^/]*\.(?:spec|test)\.tsx?$/u` 仅匹配文件名**开头**为 `roundN-` 且后缀为 `.spec/.test` 的文件，漏掉 10 个真实存量文件：
  - 中间带轮次：`tests/core/ifc-round1-s1-path-fences.spec.ts`、`tests/core/knowledge-round1-s2.spec.ts`
  - 辅助文件：`tests/host/helpers/round4-r7-route-calls.ts`
  - 切片命名：`tests/core/ifc-s2-guards.spec.ts`、`tests/core/v6-slice1-foundations.spec.ts`、`tests/core/v6-slice2-growth-core.spec.ts`、`tests/core/v6-slice3-sleep-and-hub.spec.ts`、`tests/host/v6-slice1-host-wiring.spec.ts`、`tests/host/v6-slice2-growth-coordinator.spec.ts`、`tests/client/v6-growth-slots.spec.ts`
- 同文件 `:550-582` 的 `bugAnchoredTitleCount` 仅统计 `it()` / `test()`，遗漏 `describe('BUG-NNN: ...')`（如 `tests/host/ifc-taint-hardening.spec.ts:62`、`tests/host/cabinet-bootstrap-order.spec.ts:24`）。

## 根因（读码确认）
`ROUND_NAMED` 锚定了路径段首与 `.spec/.test` 后缀，未覆盖中段轮次/切片命名及 `helpers/`；AST 标题遍历仅匹配 `it`/`test` 调用而未覆盖 `describe`。

## 复现
1. 查看 `checks/test/asset-discipline.baseline.json`（全空）与 `tests/` 目录清单。
2. 新建 `tests/core/demo-round9-patch.spec.ts` 或在既有文件写 `describe('BUG-9999: ...', () => { it('works', ...) })`，跑 `pnpm test:checks`：`assetDisciplineProblems` 不会拦截。

## 修复方案（候选，未选定）
- 方案 A：先将现有 10 个文件按所守领域重命名（或合并入对应域测试文件）并清理 `describe('BUG-NNN')`，同步收紧 `lanes.ts` 的 `ROUND_NAMED`（覆盖中段 `round\d+` / `v\d+-slice\d+` 与 `helpers/`）及 `bugAnchoredTitleCount`（覆盖 `describe`），保持基线继续为 0（代价：一次性触及 10 个测试文件路径及引用）。
- 方案 B：先收紧 `lanes.ts` 检测口径并将这 10 项写入 `asset-discipline.baseline.json` 冻结棘轮，再分批迁移重命名（代价：需带审批元数据的临时基线项，迁移分两步）。
