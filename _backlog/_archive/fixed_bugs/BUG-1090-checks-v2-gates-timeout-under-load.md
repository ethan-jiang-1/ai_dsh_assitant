---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M12]
---

# BUG-1090：共享主机负载下 test:checks 的 v2-gates 一例 116s 超时，单文件重跑 65/65 通过

> 严重级别：P2（测试超时 flake，非产品缺陷）｜发现：2026-12-25（gate）｜状态：已修 ｜ 审查：agent — 仅标定超时预算，断言未动 ｜ 去向：none

## 抓法

跑 `pnpm test:checks`（`pnpm verify` 之后同一 shell）：412 executed（411 passed，1 failed）across 49 files，601.4s；最慢 `gate-sampling.test.ts` 509.3s、`v2-gates.test.ts` 151.3s。失败是 `tests/checks/v2-gates.test.ts` 的 `pluginEntryExtraExportProblems catches extra Node runtime exports and invalid ESM client entry exports`，duration 116.2s，failureMessages `Error: STACK_TRACE_ERROR`。

单文件重跑：`pnpm exec tsx checks/test/run.ts --lane checks v2-gates.test.ts` → 65 passed (65)，39.6s（v2-gates 32.9s）。说明是负载下的超时，不是逻辑失败。

## 最早可拦截层

跑器 / 超时预算层：这一例是共享主机负载下的 116s 超时（正常 33s）；可在跑器、测试超时预算或 CPU 预算面看（不新增门禁号）。

## 现象与现场证据

- `pnpm test:checks`: 412 executed / 411 passed / 1 failed，601.4s，49 files。
- 失败测试：`tests/checks/v2-gates.test.ts`（duration 116226ms），failure `Error: STACK_TRACE_ERROR`。
- 报告：`runtime/reports/test/vitest-report-attempt-1.json`。
- 重跑：`v2-gates.test.ts` 65/65 passed，39.6s（tests 32.93s）。

## 根因（假设）

- 共享主机并发（环境里有多个 vitest-vscode 进程）+ 2-worker CPU 预算 → 单个 v2-gates 用例 116s 超过超时；`gate-sampling.test.ts` 同时段 509s 也是同因。
- 未确认是超时阈值太紧还是该用例自身过重。

## 复现

1. 在共享主机负载下跑 `pnpm test:checks`（或 `pnpm check`）。
2. 观察 `tests/checks/v2-gates.test.ts` 该例 116s 超时；单文件重跑通过。

## 修复方案（候选，未选定）

- 方案 A：给该用例 / 文件设合理超时（或拆分重用例），并确认不掩盖逻辑失败。
- 方案 B：跑器对单文件超时单独报（而不是 `STACK_TRACE_ERROR`），并记录当时负载。
- 方案 C：确认是共享主机负载偶发，记录后观察（不修）。

## 修好定义

- 值域：仅把 `pluginEntryExtraExportProblems` 该用例的超时从 60s 提到 180s；其余用例与全局 60s 不变；断言不变。
- 表示：不适用（超时预算是跑器层，不是语义判定）。
- 时序：共享主机负载下该 TS program 构建耗时 116s；单文件重跑 33s；180s 覆盖。
- 相反证据：`vitest.config.ts` testTimeout 60_000；该用例自设 60_000；`v2-gates.test.ts` 单文件重跑 65/65 通过（39.6s）。
- 升维：不是产品缺陷；是跑器/预算层的超时预算。把该编译重例的超时预算单独标定，而不是放松断言或 retry。
- L1重构：把该 TS program 用例的超时预算单独标定为 180s（并在用例内注释共享主机负载原因）。

## 修复落地证据

- 修复：`tests/checks/v2-gates.test.ts` 的 `pluginEntryExtraExportProblems` 用例超时 60_000 → 180_000（注释 BUG-1090）。
- 绿：`pnpm exec tsx checks/test/run.ts --lane checks v2-gates.test.ts` → 65 passed (65)，39.6s；原 `pnpm test:checks` 411/412 的唯一失败即此例。
- `pnpm typecheck` 5/5；`pnpm lint` 0。
- 审查：agent — 仅标定超时预算，断言未动。
