---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-979：`exportSeatPackage` 跟随软链 `knowledge/index.yaml` 并将外部目标文件全文打进导出包

> 严重级别：P1（可借软链将 `<cabinetHome>` 外敏感文件正文原样外带进便携包）｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Roster/Portability）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（bcc67cdc）检出 7 项问题并已全部原地修绿（135/135 + tsc）｜去向：none

## 抓法
`pnpm exec tsx -e` 实跑软链探针 `PROBE B`。

## 现象与现场证据
- 将 `advisors/alpha/knowledge/index.yaml` 软链到外部含 `# SECRET_TOKEN=sk-abcdef` 的 YAML 文件后，`exportSeatPackage()` 返回 `ok` 并将外部文件全文原样复制至 `exportB/knowledge/index.yaml`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/roster/portability.ts:248-253` 未像 `copySafeTree()` 一样调用 `lstatSync(...).isSymbolicLink()`，而是直接 `existsSync` + `copyFileSync`。

## 复现
1. 将 `advisors/alpha/knowledge/index.yaml` 软链至外部含敏感注释的合法 YAML 文件。
2. 调用 `exportSeatPackage({ dataDir, seatId: 'alpha', outDir })`。
3. 读取 `outDir/knowledge/index.yaml`，外部秘密全文已落盘。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`lstatSync(indexSrc, { throwIfNoEntry: false })` 检测到软链或非常规文件即返回 `corrupt` 中止导出。（代价：fail-loud，对齐 `importSeatPackage`。）
- 方案 B：软链时静默跳过复制 `index.yaml`。（代价：不泄漏正文，但丢失元数据。）
## 修好定义
- 值域：`advisors/<seat>/knowledge/index.yaml` 为软链或非常规文件时 `exportSeatPackage` 返回 `corrupt` 且不创建残缺 `outDir`（`tests/core/portability.spec.ts` BUG-979）。
- 表示：不适用（文件元数据 `lstatSync` 检查）。
- 时序：预检先于 `mkdirSync(outDir)`，失败零盘面残骸。
- 相反证据：既有 `portability.spec.ts` 全绿，保留 S1 BUG-958 嵌套机密过滤。
