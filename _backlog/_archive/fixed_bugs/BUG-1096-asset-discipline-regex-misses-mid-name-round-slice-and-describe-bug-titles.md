---
status: 已修
severity: P2
opened: 2026-12-26
source: audit
classes: [M1, M12]
---

# BUG-1096：`asset-discipline` 正则漏检 10 个中间含轮次/切片名测试文件与 `describe('BUG-NNN')`

> 严重级别：P2（`asset-discipline.baseline.json` 显示 0 债但实际仍有 10 个轮次/切片命名测试与 `BUG-NNN` 分组标题漏网）｜发现：2026-12-26（读码审计）｜状态：已修｜审查：agent — 方案 A 先清 4 处 `as unknown` 并删棘轮、重命名全部 10 文件、AST 改写 47 处 `describe('BUG-NNN')`、扩展 `walkTestCodeFiles` 与正则并跑全量门禁复核｜去向：none（属测试资产纪律门禁收紧，无需新 Note）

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

## 修复方案（已选定方案 A）
- 已实施 **方案 A**：先消除 `tests/client/v6-growth-slots.spec.ts`（2 处）与 `tests/host/v6-slice2-growth-coordinator.spec.ts`（2 处）共 4 处 `as unknown` 并从 `checks/gates/unknown-casts.baseline.json` 净减删除（避免 Gate 2 `0 → 1` 基线搬移增长报错）；将全部 10 个轮次/切片命名测试与辅助文件 `git mv` 为领域名并同步更新 2 处 helper import、1 处注释与 3 份 `notes/implemented/*.md` 路径；经 TS AST 将全仓 47 处 `describe('BUG-NNN ...')` 重写为 `<invariant> (BUG-NNN)` 保留编号追溯；扩展 `checks/test/lanes.ts` 的 `walkTestCodeFiles`（含 `helpers/`）、`ROUND_NAMED`（覆盖中段 `roundN` / `sliceN` / `vN-sliceN` / `sN`）与 `bugAnchoredTitleCount`（覆盖 `describe`），保持 `asset-discipline.baseline.json` 继续为 0。

## 修好定义
- 值域：`tests/checks/test-runner.test.ts` `counts it.each / test.for anchors and describe() BUG-prefixed titles too` 与 `catches mid-name round/slice test files and round-named helpers while allowing v2-bundle domain names` 覆盖中段 `roundN`、`vN-sliceN`、`sN`、`helpers/` 辅助文件与 `describe('BUG-NNN')`，且放行 `v2-bundle.spec.ts` 等正当领域名。
- 表示：AST 遍历匹配 `describe` / `it` / `test` 及其 `.each` / `.for` 链式调用的字符串字面量与无插值模板字面量，不误伤 fixture 字符串数据。
- 时序：不适用（静态测试发现与文件命名门禁，无运行态并发或重试状态）。
- 相反证据：`git grep` 校验全仓非归档目录对 10 个旧路径的引用均已更新（含 3 份 `notes/implemented/*.md` 与 2 处 helper import）；`checks/gates/unknown-casts.baseline.json` 净减 2 文件 4 处，无搬移增长。
- 升维：已在测试框架静态门禁层（`checks/test/lanes.ts`）把轮次/切片命名与 `describe('BUG-NNN')` 机械封死，防止历史债务再次滑入 `tests/`。
- L1重构：以 `walkTestCodeFiles` + 通用中段正则 `ROUND_NAMED` + AST `describe`/`it`/`test` 统一扫描替代原仅锚定段首与 `it`/`test` 的脆弱局部检查，同时净清 4 处 `as unknown` 强转。
