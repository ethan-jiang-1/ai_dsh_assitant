---
status: 已修
severity: P0
opened: 2026-12-04
---

# BUG-264：`checks/test/run.mjs` 在 `--all` / 默认模式下全局泄漏 `live` 车道 `allowSkip`，致 `.skip`/`.todo` 与 0 用例守卫失效

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P0（当无 `DEEPSEEK_API_KEY` 跑默认 `pnpm test` 时，`live` 自跳过使整份 Vitest 报告的 `skippedOnlyAllowed` 变 `true`，放行其余车道的空测试与 `.skip`）｜发现：2026-12-04（源码深度审计（`checks/test/run.mjs`））｜状态：排查中

## 现象与现场证据

1. [checks/test/run.mjs](../../../checks/test/run.mjs#L247-L285) 在未传 `--lane`（即默认 `pnpm test` / `--all` / 单文件过滤）时把 `live` 纳入 `selected`，使 `skipAllowed = true`。
2. 第 379–381 行将全局 `{ allowSkipOnly: options.allowSkipOnly === true || skipAllowed }` 传入 [evaluateVitestReport](../../../checks/test/run.mjs#L143-L177)，只要 `tests/live/advisor-smoke.live.e2e.ts` 自跳过使 `skipped > 0`，即令 `skippedOnlyAllowed === true`，同时跳过第 147 行与第 174 行的 `0 test cases executed` / `skipped/todo` 检查。

## 根因（读码确认）

- `allowSkip` 本应只对声明了 `allowSkip: true` 的 `live` 车道文件生效，但 `evaluateVitestReport` 将其作用于整次运行的总报告统计。

## 复现

1. 在未设 `DEEPSEEK_API_KEY` 的环境下向 `tests/core/` 写入一个空套件（0 用例）或含 `describe.skipIf(true)` 的测试文件。
2. 执行 `pnpm test`（默认 `node checks/test/run.mjs`），观察 `evaluateVitestReport` 返回 `ok: true` 且以退出码 0 放行。

## 修复方案（候选，未选定）

- **方案 A**：按车道分别校验每个目标文件，仅对属于 `allowSkip: true` 车道的 `rel` 允许 `executed === 0 && skipped > 0`，其余 `checks`/`spec`/`e2e` 文件严格要求 `executed > 0 && skipped === 0 && todo === 0`（代价：需将 `byLane` 归属传入 `evaluateVitestReport`）。
- **方案 B**：将 `live` 从默认 `selected` 中拆分，仅在显式 `--lane live` 时才启用 `skipAllowed`（代价：改变默认 `pnpm test` 输出中显示 `live` 跳过提示的既有行为）。

## 修好定义

- 按 Slice 1 根因修复基础设施、测试跑器、Eval、门禁、探针或发包链路，补齐互补反例并经 checks 门禁套验证通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 1）
- 关联验证套件：[tests/checks/](../../../tests/checks/README.md) · [checks/gates/](../../../checks/gates/shared.mjs) · [checks/test/run.mjs](../../../checks/test/run.mjs) · [checks/eval/](../../../checks/eval/lib/harness-adapter.mjs)
- 验证结果：`pnpm test:checks` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke`；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
