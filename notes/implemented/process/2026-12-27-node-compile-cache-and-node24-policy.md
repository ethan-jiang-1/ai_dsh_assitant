# Agent Note: Node 模块编译缓存落地与 Node 24 维持策略

Status: implemented

## Problem

在没有显式配置 `NODE_COMPILE_CACHE` 的前提下，本仓的 CI 与本地研发工具链同时存在三类摩擦：

1. **碎片化缓存落入临时排查树**：`pnpm` 与 `tsc` 默认调用 `module.enableCompileCache()`，在未指定 `NODE_COMPILE_CACHE` 时回落到 `os.tmpdir()/node-compile-cache`。由于本仓按硬规则 9 将 `TMPDIR` 收进 `runtime/tmp/`（`tools/dev/dsh.ts`、`checks/test/run.ts`、`vitest.config.ts`、`checks/release/smoke-helpers.ts`），缓存既污染未在 `RUNTIME_TMP_BUCKETS` 登记的 `runtime/tmp/` 根与 `runtime/tmp/vitest/` 并被 `pnpm sweep` 反复清除，又让普通 `node`、`tsx`、`dsh` 与 Vitest worker 吃不到统一缓存命中。
2. **CI 根分区写盘风险**：未重定向 `NODE_COMPILE_CACHE` 时，GitHub Actions lane 中最早的 `pnpm` / `tsc` 调用把 V8 字节码缓存写向根分区 `/tmp`，偏离上游 `vendor/dsh` CI 已验证的 `runner.temp` 重定向实践。
3. **Node 大版本策略需要显性边界**：围绕研发提速，需要明确本仓当前不升级到 Node 26，继续以 Node 24.x 作为本地与 CI 统一运行时，避免后继者反复重议「升 Node 换性能」。

## Decision

1. **CI 双工作流重定向至 `runner.temp`（不持久化）**：
   - [`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml) 与 [`.github/workflows/e2e.yml`](../../../.github/workflows/e2e.yml) 在 `actions/checkout@v4` 之后、`pnpm/action-setup@v4` 之前通过 `$GITHUB_ENV` 写入 `NODE_COMPILE_CACHE=${{ runner.temp }}/node-compile-cache`（`e2e.yml` 的无 Key Preflight 保持首步）。
   - 该目录仅承载单 job 内瞬态命中，不加入 `actions/cache`；[`tests/checks/vendor-artifact-cache.test.ts`](../../../tests/checks/vendor-artifact-cache.test.ts) 的 `compileCacheWorkflowProblems` 锁死顺序、目标路径与禁持久化契约。
2. **本地三层同源注入，不预建目录、不覆写显式值**：
   - 仓根 `.envrc` 供装有 `direnv` 的开发环境项目级注入 `${XDG_CACHE_HOME:-$HOME/.cache}/node-compile-cache`；
   - [`tools/dev/env.sh`](../../../tools/dev/env.sh) 覆盖 `pnpm start`、`pnpm e2e:ui`、`tools/dev/prepare.sh`、`tools/dev/setup.sh` 与托管 `pre-push` hook；
   - 纯 Node 24 零依赖模块 [`tools/dev/compile-cache.ts`](../../../tools/dev/compile-cache.ts) 接入 6 处入口：[`tools/dev/dsh.ts`](../../../tools/dev/dsh.ts)、[`checks/test/cpu-budget.ts`](../../../checks/test/cpu-budget.ts)（经 `applyBudgetedToolEnv` 覆盖 `checks/test/run.ts`、`checks/verify/run.ts`、`checks/verify/run-budgeted.ts`、`checks/eval/run.ts`、`tools/maintenance/probe-gates.ts`）、[`checks/verify/typecheck.ts`](../../../checks/verify/typecheck.ts)、[`checks/release/smoke-helpers.ts`](../../../checks/release/smoke-helpers.ts)、[`probes/cdp/probe-service.ts`](../../../probes/cdp/probe-service.ts) 与 [`checks/eval/lib/harness-adapter.ts`](../../../checks/eval/lib/harness-adapter.ts)。
   - 三层共用同一语义：仅在 `NODE_COMPILE_CACHE` 未定义时补默认（绝不覆写 CI 的 `runner.temp` 或调用者显式 `""` 停用）；尊重 `NODE_DISABLE_COMPILE_CACHE`（非空且非 `'0'`）；不调用 `mkdir -p` / `mkdirSync`，也不回退 `os.homedir()`，交由 Node 尽力而为写入以兼容只读沙箱且不触发授权弹窗。
3. **维持 Node 24 运行时基线**：
   - 保留 `.nvmrc` 为 `24`、根与包 `package.json` 的 `engines.node` 为 `^24.22.3 || >=26.13.1`、双 workflow 为 `node-version: '24'`，由 Gate 6 与 [`tests/checks/node-floor.test.ts`](../../../tests/checks/node-floor.test.ts) 持续锁死。
   - 重评条件登记在 `_backlog/` 的触发器账本（Node 24 临近维护期结束、`vendor/dsh` 切换默认 CI 运行时或产物要求 Node 26、或出现确证仅 Node 26 可解的阻塞问题）。

## Alternatives considered

- **立即升级 CI 与本地默认运行时到 Node 26**：否决。本仓当前校验耗时主要来自串行步骤、`tsc` 全量扫描与子进程 spawn 数量；V8 新特性（Undici 8、Buffer pool、Temporal 等）不是本仓瓶颈，反而会引入 ABI 与运行时迁移成本。满足重评条件后再议。
- **用 `actions/cache` 跨 job 持久化 `node-compile-cache`**：否决。单 job 内瞬态命中已拿走绝大部分收益；跨 job 保存会增加缓存体积、网络拉取时间与路径失效管理复杂度，并破坏既有单 `actions/cache` 产物缓存契约。
- **把本地编译缓存放进 `runtime/tmp/` 或依赖系统 `/tmp`**：否决。放进 `runtime/tmp/` 会与本仓可随时清扫的 scratch 契约冲突并反复被 `pnpm sweep` 清空；依赖各命令自己的 `TMPDIR` 则会让缓存碎片化并让普通 `node` / `tsx` / `dsh` 调用错失命中。
- **只在用户全局 shell profile 导出，或仅提供 `.envrc`**：否决。全局 export 会污染无关仓库并造成缓存堆积；仅提供 `.envrc` 在未安装 `direnv` 的本机环境、非交互 shell 与 coding agent 一次性命令中均不生效。

## Consequences

- **换来**：CI 的 `pnpm` / `tsc` 与全部下游 Node/tsx/Vitest 子进程统一写入 `runner.temp`；本地高频命令共享 `~/.cache/node-compile-cache`（或 `$XDG_CACHE_HOME/node-compile-cache`）且不再向 `runtime/tmp/` 写入未登记的缓存碎片；覆盖率采集保持精度（V8 `Profiler.startPreciseCoverage` 与冷/热编译缓存共存无差异，且 Node 在 `NODE_V8_COVERAGE` 下自动互斥）。
- **代价**：`tools/dev/compile-cache.ts` 与 `.envrc`、`tools/dev/env.sh` 需维持同一环境变量优先级语义（已由单测与 AST 接线测试共同守住）；编译缓存属「顺手赚」（典型 spawn 密集入口收益显著，单次 `tsc` 文件扫描与 vite 转换本身不受加速），结构性提速仍需并行 job 或增量 `typecheck`。
- **边界**：受限只读沙箱未放行缓存目录时，Node 静默退化为普通编译（缓存未命中而非失败），不新增任何目录预建或审批请求；隔离测试与评估沙箱在替换 `HOME` / `TMPDIR` 之前读取宿主编译缓存路径，避免缓存目录随临时沙箱销毁。

## Testing

- [`tests/checks/vendor-artifact-cache.test.ts`](../../../tests/checks/vendor-artifact-cache.test.ts)：验证 `ci.yml` 与 `e2e.yml` 均在 `actions/checkout` 后、`pnpm/action-setup` 与 `actions/setup-node` 前注入 `NODE_COMPILE_CACHE=${{ runner.temp }}/node-compile-cache`，且不误指 `/tmp`、相对路径或进 `actions/cache`（含负控）。
- [`tests/checks/node-env.test.ts`](../../../tests/checks/node-env.test.ts)：验证 `tools/dev/env.sh` 按 `XDG_CACHE_HOME` → `HOME/.cache` 设默认、不预建目录、不覆写既有值（模拟 CI）并尊重显式 `""` 停用。
- [`tests/checks/compile-cache.test.ts`](../../../tests/checks/compile-cache.test.ts)：覆盖 `tools/dev/compile-cache.ts` 纯函数语义、`.envrc` shell 行为、6 处本地入口 AST `CallExpression` 接线，以及真实 Node 24 子进程在启用 / 置空 / `NODE_DISABLE_COMPILE_CACHE=1` 三种模式下的缓存落盘行为。
