---
status: 已结
opened: 2026-12-24
---

# 任务：共享宿主机 CPU 预算与进程优先级让路

> 立卡：2026-12-24 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：是 ｜ 审查：通过（自检 + typecheck/lint/dup/checks/eval-audit/verify 绿）

**问题与期望结果：** 本仓与其他 DSH 仓、日用 `dsh web`、编辑器及浏览器共用同一台 10 核 macOS 机器；虽然 `vitest.config.ts` 已在 `e0913544` 将 `maxWorkers` 降到 `2`，但：① Vitest 4 在内部用 `parseInt(process.env.VITEST_MAX_WORKERS)` 覆写 `resolved.maxWorkers`，环境变量为无效值或 `0` 时会静默回落到 `availableParallelism() - 1`（9）；② `checks/verify/typecheck.ts` 仍以无界 `Promise.all` 并发拉起 5 个 `tsc`；③ `pnpm lint` / `pnpm lint:fix`（`oxlint --type-aware` + `tsgolint`）与 `pnpm dup`（`jscpd`）默认吃满 10 核；④ `checks/test/run.ts`、`checks/verify/run.ts`、`probe-gates.ts`、`checks/eval/run.ts` 及两条 CDP 探针均未下调调度优先级。期望把跨仓复盘经验适配成本仓方案：单一预算模块 + 环境变量消毒 + 有界并发 + 原生 `os.setPriority` 让路，且不抬高既有 Vitest 上限 `2`、不给交互式 `dsh web` 降权。
**当前情况：** 全部切片已落地并通过验证，Agent Note 已归档入 `notes/implemented/testing/` 并经 `docs/testing.md` 入链。
**未决问题：** 无。
**下一步：** 已结案归档。

## 外部结果三要素

- **触发**：在多仓共用 10 核开发机上跑 `pnpm test`、`pnpm typecheck`、`pnpm lint`、`pnpm dup`、`pnpm verify`、`pnpm probe:gates`、`pnpm eval` 或 CDP 旅程探针。
- **用户得到**：测试与校验进程自动遵守有界并发上限（Vitest 与 `typecheck` 封顶 `2`，`oxlint`/`tsgolint`/`jscpd`/`tsdown` 封顶 `4`）并以 `PRIORITY_BELOW_NORMAL`（POSIX `nice=10`）让路给宿主 GUI/编辑器/浏览器；无效 `VITEST_MAX_WORKERS` 不再静默回落 9 worker；可通过显式环境变量覆写或关闭让路。
- **完成条件**：`pnpm typecheck`、`pnpm lint`、`pnpm dup`、直接 `vitest run`、`pnpm test:checks`、`node checks/eval/run.ts --audit-only`、`pnpm verify` 全绿，文档与 `notes/implemented/testing/` 决定记忆同步落地并结卡。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `docs/testing.md` 直链、`notes/rejected/` 与 `_backlog/triggers.md`。[`notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md`](../../../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md) 决定将 5 个独立 `tsc` 改为并发执行，但未限制共享宿主机并发度；本任务将其收敛为有界并发池（默认 `2`）并保留单门串行 `run-gates.ts`（不触发既有 trigger）。未命中 `notes/rejected/` 重启条件。
- 明确不采纳项：不将 Vitest 上限抬到 `4`（2026-12-20 实测 `3` 会引发偶发超时，`2` 全量 953/953 绿）；不做 `os.loadavg()` 自动降档（macOS 负载均值含不可中断等待线程，易误判）；不做跨仓共享临时锁（违反 Gate 10 且存在死锁/饿死风险）；不改动 `packages/dsh-smart-assistant/package.json` 的 `build`（保持 Gate 12 发布包自闭）；不给 `tools/dev/start.sh` / `dsh.ts` / `e2e-world.ts` 降权。

## 验收标准

- [x] 新增 `checks/test/cpu-budget.ts`（纯 Node 24 可直跑，零第三方依赖），统一导出 `vitestWorkerBudget`、`typecheckWorkerBudget`、`toolThreadBudget`、`buildBudgetedToolEnv`、`applyBudgetedToolEnv`、`resolvePriorityTarget`、`lowerProcessPriority`。
- [x] `vitest.config.ts` 使用 `vitestWorkerBudget()`；`checks/test/run.ts` 无条件传 `--maxWorkers=<N>`（位于 `if (options.coverage)` 之前）、从子环境删除 `VITEST_MAX_WORKERS` 防 Vitest 内部 `parseInt` 缺陷、非 `--quiet` 时打印解析后预算、调用 `lowerProcessPriority()` 并传入 `GOMAXPROCS`/`RAYON_NUM_THREADS`。
- [x] `checks/verify/typecheck.ts` 改用有界 worker 池（默认上限 `2`，保留输出保序与空工程 fail-closed）并调用 `lowerProcessPriority()`。
- [x] 新增 `checks/verify/run-budgeted.ts`（白名单 `oxlint` / `jscpd`），`package.json` 的 `lint`、`lint:fix`、`dup` 改为经其运行。
- [x] `checks/verify/run.ts`、`tools/maintenance/probe-gates.ts`、`checks/eval/run.ts`、`probes/cdp/webui-frozen-journeys.ts`、`probes/cdp/webui-ux-walk.ts` 接入 `lowerProcessPriority()`（前三者同时应用 `applyBudgetedToolEnv`）。
- [x] 新增 `tests/checks/cpu-budget.test.ts` 并更新 `test-runner.test.ts` 与 `vendor-stamp-and-typecheck.test.ts`；上述验证命令全绿。
- [x] 同步更新 `checks/test/README.md`、`checks/verify/README.md`、`docs/testing.md`、`docs/reference/commands.md`、`docs/guides/dev-loop.md`，新增 Agent Note `notes/implemented/testing/2026-12-24-shared-host-cpu-budget-and-priority-yielding.md` 并在 `2026-12-13` Note 补互链。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | 立卡 + 新增 `checks/test/cpu-budget.ts` | 完成 | 纯 Node 24 零依赖模块落盘 |
| S2 | 接线 `vitest.config.ts`、`checks/test/run.ts`、`typecheck.ts`、`run-budgeted.ts`、`package.json` 及 5 个重型跑器 | 完成 | `pnpm typecheck` 5/5 (22.82s, `concurrency=2`)、`pnpm lint` 绿、`pnpm dup` 0 克隆、`node checks/eval/run.ts --audit-only` ok |
| S3 | 新增 `tests/checks/cpu-budget.test.ts` 并更新既有断言 | 完成 | 直接 `vitest run tests/checks/cpu-budget.test.ts` 9/9；`pnpm test:checks` 47 文件 398/398 (104.7s, `maxWorkers=2; nice=10`) |
| S4 | 同步 README / `docs/` / Agent Note，全量门禁验证并结卡 | 完成 | `pnpm verify` 17/17 绿；Agent Note [共享宿主机 CPU 预算与进程优先级让路](../../../notes/implemented/testing/2026-12-24-shared-host-cpu-budget-and-priority-yielding.md) 经 `docs/testing.md` 入链 |

## 关闭条件

全部切片完成、验收命令全绿、Agent Note 落盘并经 `docs/testing.md` 入链后，已翻 `status: 已结` 并移入 `_backlog/_archive/settled_issues/`。
