# Agent Note: 共享宿主机 CPU 预算与进程优先级让路

Status: implemented

## Problem

在 10 核开发机上，本仓常与兄弟 DSH 仓库、日用 `dsh web`、编辑器及浏览器同时运行。跨仓复盘显示默认并发会打满整机并饿死交互进程。逐项核查本仓真实入口后发现四处缺口：

1. **Vitest 4 环境变量静默回落**：尽管 [`vitest.config.ts`](../../../vitest.config.ts) 已在 `e0913544` 将 `maxWorkers` 降为 `2`，但 Vitest 4 内部会在合并配置与 CLI 参数之后执行 `if (process.env.VITEST_MAX_WORKERS) resolved.maxWorkers = Number.parseInt(process.env.VITEST_MAX_WORKERS)`。一旦外层环境变量为空白、`"0"` 或非数字字符串，结果变为 `0`/`NaN`（falsy），Vitest 随即静默回落到 `availableParallelism() - 1`（10 核机上为 `9`）。
2. **`pnpm typecheck` 无界 5 路并发**：[`checks/verify/typecheck.ts`](../../../checks/verify/typecheck.ts) 通过无界 `Promise.all` 同时拉起 `core`、`host`、`client`、`test`、`scripts` 五个 `tsc --noEmit` 进程，瞬时争抢 5 核与多 GB 内存。
3. **重型静态分析器默认吃满全部核心**：`pnpm lint` / `pnpm lint:fix`（`oxlint --type-aware` 叠加 Go 版 `tsgolint`）与 `pnpm dup`（`jscpd --workers auto`）未传线程/并发上限，也未设置 `GOMAXPROCS` / `RAYON_NUM_THREADS`。
4. **运行态缺乏调度优先级让路**：`checks/test/run.ts`、`checks/verify/run.ts`、`tools/maintenance/probe-gates.ts`、`checks/eval/run.ts` 及两条 CDP 探针均以默认优先级（`nice=0`）运行，与日用宿主竞争时间片。

## Decision

1. **单一 CPU 预算与让路模块（[`checks/test/cpu-budget.ts`](../../../checks/test/cpu-budget.ts)）**：纯 Node 24 可直跑、零第三方依赖，集中导出：
   - `vitestWorkerBudget()`：`ASSISTANT_TEST_WORKERS` → `VITEST_MAX_WORKERS` → `max(1, min(2, floor(cores / 2)))`，保留本仓 2026-12-20 实证封顶 `2`；
   - `typecheckWorkerBudget()`：`ASSISTANT_TYPECHECK_WORKERS` → `ASSISTANT_TOOL_WORKERS` → `max(1, min(2, floor(cores / 2)))`；
   - `toolThreadBudget()`：`ASSISTANT_TOOL_WORKERS` → `max(1, min(4, floor(cores / 2)))`；
   - `applyBudgetedToolEnv()` / `buildBudgetedToolEnv()`：仅在未设置或为空白时补默认 `GOMAXPROCS` 与 `RAYON_NUM_THREADS`；
   - `lowerProcessPriority()`：基于 Node 原生 `os.setPriority(0, PRIORITY_BELOW_NORMAL)`（POSIX `nice=10`，子进程继承；Windows 为 `BELOW_NORMAL_PRIORITY_CLASS`），当前优先级已 `>= target` 时跳过（幂等不叠加），不支持环境静默返回 `unsupported`，支持 `ASSISTANT_TEST_NICE=0|false|off|no` 关闭或设为 `1..19`。
2. **修复 Vitest 参数与环境变量消毒（[`vitest.config.ts`](../../../vitest.config.ts) + [`checks/test/run.ts`](../../../checks/test/run.ts)）**：
   - `vitest.config.ts` 使用 `vitestWorkerBudget()`，让绕过 runner 的直接 `vitest run` 也继承上限；
   - `checks/test/run.ts` 在 `if (options.coverage)` 之前无条件追加 `--maxWorkers=${maxWorkers}`，向子环境传入 `GOMAXPROCS` / `RAYON_NUM_THREADS`，并显式 `Reflect.deleteProperty(childEnv, 'VITEST_MAX_WORKERS')` 彻底堵死 Vitest 内部 `parseInt` 回落缺陷；仅在非 `--quiet` 时打印解析后的预算与 `nice` 状态。
3. **收敛 `typecheck` 与重型分析器（[`checks/verify/typecheck.ts`](../../../checks/verify/typecheck.ts) + [`checks/verify/run-budgeted.ts`](../../../checks/verify/run-budgeted.ts)）**：
   - `runTypecheckProjects` 改用有界 worker 池（默认 `2`，严格保序并保留空输入 fail-closed）；
   - 新增白名单封装 `checks/verify/run-budgeted.ts`（仅允许 `oxlint` 与 `jscpd`），在调用者未显式传入时前置 `--threads=<N>` / `--workers <N>`，并注入 `GOMAXPROCS`、`RAYON_NUM_THREADS` 与优先级让路；[`package.json`](../../../package.json) 的 `lint`、`lint:fix`、`dup` 改为经其执行。
4. **全重型检查入口接入让路，保护交互宿主**：
   - `checks/verify/run.ts`、`tools/maintenance/probe-gates.ts`、`checks/eval/run.ts` 调用 `lowerProcessPriority()` 与 `applyBudgetedToolEnv(process.env)`（使 Gate 7 `tsdown` 与 Gate 12 `tsc` 继承预算）；
   - `probes/cdp/webui-frozen-journeys.ts` 与 `probes/cdp/webui-ux-walk.ts` 调用 `lowerProcessPriority()`；
   - 明确**不降权** `tools/dev/start.sh`、`tools/dev/dsh.ts`、`tools/dev/e2e-world.ts`（被保护的交互宿主），也**不改动** `packages/dsh-smart-assistant/package.json` 的 `build` 脚本（维持 Gate 12 发布包自闭）。

## Alternatives considered

- **照搬兄弟仓将 Vitest 上限设为 `4`**：否决。本仓 2026-12-20 实测 `3` 个 worker 已会让 `assembled-web-boot.spec.ts` 触发偶发超时，`2` 才稳定 953/953 绿；抬高上限会同时增加宿主机压力与假红。
- **保留 `typecheck.ts` 无界 5 路 `Promise.all`**：否决。虽然单机空闲时略快，但在多仓并发下同时启动 5 个 `tsc` 会抬高 CPU 尖峰和内存占用；有界池在默认 `2` 并发下兼顾吞吐与宿主可用性。
- **使用 POSIX `nice -n 10` 外壳命令包装 child_process**：否决。仅适用于 POSIX、多一层外壳进程，且嵌套运行可能叠加 `nice`（如 `10 + 10 = 20`）或影响退出信号转发；Node 原生 `os.setPriority` 跨平台且支持幂等检查 `current >= target`。
- **读取 `os.loadavg()` 动态把 worker 降到 `1`**：否决。macOS 的负载均值计入不可中断 I/O 与 Mach/GPU 等待线程，即便 CPU 半闲也常达 20–30+，会导致测试长期误判降档。
- **建立跨仓共享锁文件串行化整机测试**：否决。任何硬编码系统临时目录或跨仓共享临时根的锁都会触犯本仓 Gate 10 隔离红线，且跨仓无统一协议易造成死锁或短命令饿死。

## Consequences

- 测试与重型校验是**主动让路**而非提速：`typecheck` 与分析器在空闲机器上可能比无界并发略慢，但换来共用机器上宿主 GUI 与编辑器的响应性，以及更低的偶发超时概率。
- `maxWorkers` 约束的是并发任务数，在 `isolate: true` 模式下文件切换时旧 worker 异步退出期间瞬时存活进程数可能略高于 `2`。
- 所有重型脚本共享同一套环境变量约定（`ASSISTANT_TEST_WORKERS`、`ASSISTANT_TYPECHECK_WORKERS`、`ASSISTANT_TOOL_WORKERS`、`ASSISTANT_TEST_NICE`），便于临时全速运行或排查。
- 交互式 `pnpm start` / `pnpm e2e:ui` / `pnpm dsh` 与发布包 `build` 不受影响。

## Testing

- [`tests/checks/cpu-budget.test.ts`](../../../tests/checks/cpu-budget.test.ts)：覆盖全部预算公式、优先级顺序、非法值回落、`buildBudgetedToolEnv`、`lowerProcessPriority` 幂等/禁用/异常处理、`buildBudgetedToolInvocation` 白名单与标志透传、全入口接线契约，以及真实子进程下 `VITEST_MAX_WORKERS=lots` 消毒、启动横幅与 worker 优先级继承（POSIX `getPriority(0) >= 10`）；
- [`tests/checks/test-runner.test.ts`](../../../tests/checks/test-runner.test.ts)：更新 `vitest.config.ts` 守卫以锁定 `maxWorkers: vitestWorkerBudget()`；
- [`tests/checks/vendor-stamp-and-typecheck.test.ts`](../../../tests/checks/vendor-stamp-and-typecheck.test.ts)：验证 `runTypecheckProjects` 在 `{ concurrency: 2 }` 下并发度严格等于 `2` 且严格保序。
