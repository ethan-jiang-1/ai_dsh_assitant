---
status: 已修
severity: P1
opened: 2026-12-26
source: audit
classes: [M3, M4]
---

# BUG-1094：`saveDispatchRecords` / `saveMemoryProposals` / `saveConflicts` 对 `escaped` / `unreadable` 未 fail-closed 抛错

> 严重级别：P1（三份核心账本在路径软链越界或临时不可读时执行隔离与覆写，而非 fail-closed 中止）｜发现：2026-12-26（读码审计）｜状态：已修 ｜ 审查：agent — 新鲜上下文 4 枪对抗复核捕获全新 `dataDir` 退化与 `memory-write-facade.ts` 同源越界隔离并已就地修复，8 套测试 109/109 + lint + dup + verify 全绿 ｜ 去向：none

## 抓法
逐一对照全仓 6 个核心 JSON 账本 saver 的非 `ok` 分支处置策略（关联调研 [M1](../research/261226-shape-data-and-evals/261226-01-left-end-schema-and-state.md)）。

## 最早可拦截层
- 层：—

## 现象与现场证据
- 已正确 fail-closed 的 3 个 saver（[`matters.ts`](../../packages/dsh-smart-assistant/src/core/roster/matters.ts) `:178-181`、[`routines.ts`](../../packages/dsh-smart-assistant/src/core/roster/routines.ts) `:163-166`、[`growth/proposals.ts`](../../packages/dsh-smart-assistant/src/core/growth/proposals.ts) `:451-458`）均明确区分 `corrupt`（隔离后写回）与 `escaped` / `unreadable`（直接 `throw` 拒绝覆写）。
- 以下 3 个同源账本 saver 仍把所有非 `ok` / 非 `absent` 混为一谈，直接 `quarantineCorruptFile` 后继续 `atomicWriteFileSync`：
  - [`packages/dsh-smart-assistant/src/core/roster/dispatches.ts`](../../packages/dsh-smart-assistant/src/core/roster/dispatches.ts) `:120-122`（`saveDispatchRecords`）
  - [`packages/dsh-smart-assistant/src/core/brain/proposals.ts`](../../packages/dsh-smart-assistant/src/core/brain/proposals.ts) `:603-605`（`saveMemoryProposals`）
  - [`packages/dsh-smart-assistant/src/core/brain/conflicts.ts`](../../packages/dsh-smart-assistant/src/core/brain/conflicts.ts) `:71-73`（`saveConflicts`）

## 根因（读码确认）
历史修复（如 BUG-880 / BUG-975）仅在 `saveMatters` / `saveRoutines` / `saveGrowthProposals` 上拆分了 `corrupt` 与 `escaped`/`unreadable` 分支，未同步扫清同源的另 3 个账本写入器，且缺少共享的账本写前守卫辅助函数（M8 同源漂移）。

## 复现
1. 将 `<cabinetHome>/dispatches.json`（或 `shared/memory-proposals.json`、`shared/conflicts.json`）替换为指向 `<cabinetHome>` 外部文件的符号链接，或设置 `chmod 000` 使其返回 `unreadable`。
2. 调用对应的 `saveDispatchRecords` / `saveMemoryProposals` / `saveConflicts`。
3. 函数不会拒绝写入，而是调用 `quarantineCorruptFile` 改名原路径并继续 `atomicWriteFileSync` 覆写。

## 修复方案（已选定方案 A）
- 方案 A（已选）：在 `packages/dsh-smart-assistant/src/core/safety/fs.ts` 抽出单一权威写前守卫 `assertLedgerWritableOrQuarantine(loaded, absPath, relLabel)`（`escaped` / `unreadable` 直接 `throw`，仅 `corrupt` 调 `quarantineCorruptFile`），并将全仓 6 个 JSON 账本 saver（`saveMatters`、`saveRoutines`、`saveGrowthProposals`、`saveDispatchRecords`、`saveMemoryProposals`、`saveConflicts`）统一接入该守卫。
- 方案 B（未选）：仅在 3 个缺失文件复制粘贴 `if` 判断（继续保留 6 处重复写前分支，违反 SSOT）。

## 修好定义
- 值域：`assertLedgerWritableOrQuarantine` 及 6 个账本 saver 对 `ok` / `absent` 正常放行写盘，对 `corrupt` 隔离原文件后写入新账本，对 `escaped` / `unreadable` 必抛错拒绝覆写（见 `tests/core/ledger-and-boundary-invariants.spec.ts`：`assertLedgerWritableOrQuarantine distinguishes corrupt from escaped and unreadable` 与 `refuses to overwrite escaped or unreadable ledgers across all six JSON ledger savers`）。
- 表示：文件本身软链与父目录（`shared/`）软链指向 `<cabinetHome>` 外部目标，以及 `chmod 000` 不可读文件，均触发 `escaped` / `unreadable` 拒写且原外部目标文件逐字节不变、不生成 `.corrupt-*` 隔离文件（同上用例覆盖）。
- 时序：拒写抛错后原路径（含软链本身）未被改名或删除、未创建临时污染文件；而遇到真实损坏 JSON（`corrupt`）时仍先隔离备份原字节再原子写新值且可正常重读（同上用例 + `quarantines corrupt JSON without losing raw bytes before atomic save`）。
- 相反证据：`rg` 核对 `tests/core/roster-dispatches.spec.ts`、`tests/core/memory-boundaries.spec.ts`、`tests/host/dispatch-lifecycle-invariants.spec.ts`、`tests/host/brain-routes` 与 `tests/host/dream-coordinator-and-facade.spec.ts`，全部调用方在合法路径与 `corrupt` 隔离路径上保持 100% 兼容。
- 升维：已直接升维至 L1 单一写前守卫（`assertLedgerWritableOrQuarantine` + `openExistingBoundaryOrAbsent`），消灭 6 处重复写前分支并同步收口 `memory-write-facade.ts` 同源越界隔离。
- L1重构：在 `src/core/safety/fs.ts` 建立全仓唯一的 `assertLedgerWritableOrQuarantine` 与 `openExistingBoundaryOrAbsent`，将 6 个 JSON 账本 saver 与 `memory-write-facade.ts` 统一收拢到单源，从结构上消除同类账本写前分支漂移（M3/M4/M8 同源根治）。

## 修复关联
- 改动：`packages/dsh-smart-assistant/src/core/safety/fs.ts`（新增 `openExistingBoundaryOrAbsent` 与 `assertLedgerWritableOrQuarantine`）、`matters.ts` / `routines.ts` / `growth/proposals.ts` / `dispatches.ts` / `brain/proposals.ts` / `brain/conflicts.ts`（统一 6 账本 saver 与全新 `dataDir` 安全读）、`packages/dsh-smart-assistant/src/host/memory-write-facade.ts`（`recoverOnBootInternal` 仅在 `corrupt` 时隔离，不再对 `escaped`/`unreadable` 改名）。
- 回归：`tests/core/ledger-and-boundary-invariants.spec.ts`（6 账本全新 `dataDir` 初始化、叶/父软链、`chmod 000` 与 `corrupt` 原始字节隔离全覆盖）。
