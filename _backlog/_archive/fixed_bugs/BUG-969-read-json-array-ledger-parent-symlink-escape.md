---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-969：`readJsonArrayLedger` 仅 `lstat` 叶子文件，软链 `shared/` 目录可逃逸 `<cabinetHome>`

> 严重级别：P1（`matters.json` 与 `routines.json` 账本读取绕过 BUG-694 父目录软链逃逸防护）｜发现：2026-12-23（Round-7 对抗审计 · Squad 1 · Safety/FS）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（24362a27）检出 F1-F7 并已全部原地修绿；同步收口 host-fs-gateway readIndexDocument 软链对账与 service.ts commitManifest 边界透传｜去向：none

## 抓法
`pnpm exec tsx -e` 构造 `dataDir/shared -> outsideDir` 软链并调用 `readJsonArrayLedger(dataDir, 'shared/matters.json', 'matters')`。

## 现象与现场证据
- `readJsonArrayLedger parent dir symlink: { kind: 'ok', value: [ { id: 'fake' } ] }`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/safety/fs.ts:244-265`（调用方 `matters.ts:93`、`routines.ts:147`）绕过 `SafeBoundaryFs`，仅对叶子路径 `join(dataDir, relativePath)` 执行 `lstatSync`。

## 复现
1. 创建 `outsideDir/matters.json` 内容 `[{"id":"fake"}]`。
2. 建软链 `dataDir/shared -> outsideDir`。
3. 调用 `readJsonArrayLedger(dataDir, 'shared/matters.json', 'matters')`，返回 `{ kind: 'ok', value: [{ id: 'fake' }] }`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：直接委托 `SafeBoundaryFs.open({ root: dataDir, label: 'cabinet home' })` + `asRelativePath` + `readJson`。（代价：消除重复边界逻辑，完整继承逐段软链与 `realpath` 校验。）
- 方案 B：在 `readJsonArrayLedger` 内手写逐段 `lstatSync` 与 `realpathSync`。（代价：重复造轮子，不如方案 A 干净。）
## 修好定义
- 值域：`dataDir` 或账本缺失返回 `ok([])`；父目录 `shared/` 软链返回 `escaped`（`tests/core/ifc-s2-guards.spec.ts` BUG-969）。
- 表示：直接委托 `SafeBoundaryFs.open` + `asRelativePath` + `readJson`。
- 时序：不适用（只读账本加载）。
- 相反证据：对齐 `src/core/safety/fs.ts` 逐段软链不变量（BUG-694）。
