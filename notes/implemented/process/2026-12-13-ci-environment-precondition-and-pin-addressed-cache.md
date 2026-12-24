# Agent Note: CI 环境前置断言、按钉位产物缓存与收尾流水线去重

Status: implemented

## Problem

在 CI 干净克隆修复与跨仓流程对账之后，研发流程收尾与 CI 环境边界仍存在四类隐性故障源：

1. **环境缺件被报成代码回归**：`tools/dev/prepare.sh` 原先以四个 bash glob 探存在性，跳过之后没有一步校核完整性；`tools/dev/check-vendor-ready.ts` 只探两个硬编码文件。只要某个子路径导出或 `.d.ts` 声明未生成，报错就会在远处的 `pnpm typecheck` 或测试崩溃中体现，误导排障方向。
2. **原生二进制与条件导出在 Linux 跨平台下假红或漏检**：`vendor/dsh/native/system/scripts/build.ts` 在 `--host-addon-only` 下只构建宿主 `node-api` 插件（`flock`）并跳过 `static-musl`（`landlock-run`）；若前置判定不区分 `kind === 'node-api'`，Linux runner 会被未构建的 `landlock-run` 永久卡红；同时仅取 `exports` 的单个条件或忽略 `types` 会放过 `.d.ts` 与多条件导出缺失。
3. **CI 每轮重建 `vendor/dsh` 且缓存与 mtime 语义错配**：CI 每次从零执行 `prepare.sh`，且 `actions/setup-node` 的 pnpm store 缓存只哈希根 `pnpm-lock.yaml`，不感知 `vendor/dsh/pnpm-lock.yaml`；引入产物缓存后，若沿用 `vendor/UPSTREAM.md` 的 mtime 判定（`prepare.sh` 与 `tools/dev/launch-mode.ts`），`actions/checkout` 与 `actions/cache` 的恢复时序会让旧 mtime 触发整树重建或静默回落源码启动，而遗漏 `vendor/*/lib` 则会导致缓存命中却缺件。
4. **收尾冗余开销与 `E2E (with-key)` 零信号噪音**：`e2e.yml` 挂在 `push`/`pull_request` 上但仓库未配置 `DEEPSEEK_API_KEY`，导致每次提交必红；本地/CI 的 `pnpm typecheck` 串行起 5 个独立 `tsc` 进程、`pnpm check` 跑两次 `pnpm build`、`pnpm check:ci` 在 `pnpm check`（内含 `tests/checks/gate-sampling.test.ts`）之后又重复跑一遍 `pnpm probe:gates`。

## Decision

1. **单一环境前置判定器（[`checks/release/vendor-artifacts.ts`](../../../checks/release/vendor-artifacts.ts)）**：
   - 从 `vendor/dsh/pnpm-workspace.yaml` 动态枚举全部 workspace 包（不硬编码第二份目录清单），校验每个适用于当前 `os`/`cpu` 的包所声明的 `main`、`types`、`bin`、全部非通配条件 `exports` 目标、`apps/web` 的 `dist/index.html`、`node_modules/.modules.yaml`（`deps`），以及 `prebuilds.json` 中匹配本机且 `kind === 'node-api'`（Linux 再按 `libc` 收窄）的原生二进制。
   - 按准备阶段支持 `--stage deps|native|lib|web|all` 与 `--quiet`；缺失条目明确标记为 `ENVIRONMENT gap, not a code regression`；空扫描与 `vendor/dsh` 缺席均 fail closed。
   - [`tools/dev/check-vendor-ready.ts`](../../../tools/dev/check-vendor-ready.ts) 删去硬编码两文件清单，直接调用同一判定器；[`ci.yml`](../../../.github/workflows/ci.yml) 与 [`e2e.yml`](../../../.github/workflows/e2e.yml) 在消费 `vendor/dsh` 前均无条件执行 `node checks/release/vendor-artifacts.ts`。
2. **内容寻址构建印记与按钉位缓存（[`tools/dev/vendor-stamp.ts`](../../../tools/dev/vendor-stamp.ts) + [`tools/dev/prepare.sh`](../../../tools/dev/prepare.sh)）**：
   - 操作层 `tools/dev/vendor-stamp.ts` 在 gitignored 且不被 `pnpm sweep` 回收的 `runtime/state/` 下读写 `vendor-artifacts.stamp.json`（记录 `vendorSha`、`vendorLockSha256`、`platform`、`arch`、`nodeMajor`），不向 `vendor/dsh` 写任何字节。
   - `tools/dev/prepare.sh` 改用 `vendor-artifacts.ts --stage` 判定各阶段完整性，并用 `vendor-stamp.ts --check` / `--check-lock` 判定钉位与锁文件新鲜度（对未建印记的既有本地树提供一次性旧路径迁移兜底），全树自检通过后再落盘印记。
   - [`tools/dev/launch-mode.ts`](../../../tools/dev/launch-mode.ts)（由 [`tools/dev/dsh.ts`](../../../tools/dev/dsh.ts) 与 [`probes/cdp/probe-service.ts`](../../../probes/cdp/probe-service.ts) 调用）优先以 `stampSha === headSha` 决定 `built` 模式，仅在缺少印记时回退旧 mtime 比较。
   - `ci.yml` 与 `e2e.yml` 的 `setup-node` 均以多行 `cache-dependency-path` 同时追踪根 `pnpm-lock.yaml` 与 `vendor/dsh/pnpm-lock.yaml`；两者共用精确按钉位寻址的 `actions/cache@v4`（key 含 `steps.vendor.outputs.sha`、`vendor/dsh/pnpm-lock.yaml`、`runner.os`、`runner.arch`、`node24`，**严禁 `restore-keys`**，路径覆盖 `vendor/*/lib`、`packages/*/*/lib`、`apps/*/lib`、`apps/web/dist`、`native/system/packages/*/lib|bin`、`*.tsbuildinfo` 与 `vendor-artifacts.stamp.json`）。
3. **诚实触发面分离（[`.github/workflows/e2e.yml`](../../../.github/workflows/e2e.yml)）**：
   - 将真模型工作流触发面收窄为 `schedule` + `workflow_dispatch` 并保留首步 fail-loud `Preflight`，不再把密钥配置缺口计为每次提交的红色噪音（由 [`tests/checks/ci-trigger-surfaces.test.ts`](../../../tests/checks/ci-trigger-surfaces.test.ts) 双向守住 `ci.yml` 与 `e2e.yml`）。
4. **收尾去重与保持精兵门禁串行（[`checks/verify/typecheck.ts`](../../../checks/verify/typecheck.ts) + [`package.json`](../../../package.json)）**：
   - 新增只读并发 `--noEmit` 跑器 `checks/verify/typecheck.ts`，通过 `Promise.all` 并行执行 5 份相互独立的 `tsconfig`（保序输出、空输入与任一工程失败均 fail closed），保留独立 `packages/dsh-smart-assistant/tsconfig.core.json` 校验满足 Gate 6（后续无界 `Promise.all` 已收敛为有界 worker 池，见 [共享宿主机 CPU 预算与进程优先级让路](../testing/2026-12-24-shared-host-cpu-budget-and-priority-yielding.md)）。
   - `pnpm check` 直接调用 `tsx checks/test/run.ts` 消除二次 `pnpm build`；`pnpm check:ci` 显式前置 `pnpm vendor-artifacts` 并移除 `pnpm check` 之后重复的 `pnpm probe:gates`（由 `tests/checks/gate-sampling.test.ts` 在 `pnpm check` 内覆盖）。
   - V2 16 条精兵门禁（[`checks/verify/run-gates.ts`](../../../checks/verify/run-gates.ts)）保持同步串行，不引入子进程并发池复杂性，重开门槛登记在触发器账本。

## Alternatives considered

- **在 `prepare.sh` 保留硬编码目录清单，或在缓存 `actions/cache` 上配置 `restore-keys` 提高命中率**——否决。硬编码清单必然随上游新增包/导出路径漂移成第二事实源；`restore-keys` 会在升钉后恢复旧钉位产出的不完整树，直接制造「缓存命中但隐性缺件」故障。
- **靠 `vendor/UPSTREAM.md` mtime 判定缓存命中产物的可用性**——否决。Git checkout 与缓存恢复的时间戳顺序并不保证单调，mtime 错位会让缓存命中后仍重跑 4 分钟构建，或在本地误退回源码启动。
- **去掉 `e2e.yml` 的 preflight 失败或对所有无密钥 run 返回 0**——否决。遵守「跳过 ≠ 通过」底线，缺密钥必须保持失败信号，仅将触发源从提交事件收窄为定时/手动触发。
- **把 `checks/verify/run.ts` 16 条门禁拆进并发子进程池**——否决。当前 16 条门禁总墙钟约 6–13 秒，其中 Gate 15/16 各在毫秒级；当前复杂度不划算，改用触发器按实测墙钟阈值重议。

## Consequences

- `vendor/dsh` 的环境完整度判定收敛为单一源码真理，消除 `check-vendor-ready.ts` 与 `prepare.sh` 的两套影子清单；新增任何 workspace 包、导出条件或 `.d.ts` 声明均自动纳入检查，同时正确隔离 Linux `static-musl` 与它机平台二进制。
- `prepare.sh` 与 `launch-mode.ts` 在有印记时脱离文件 mtime 脆弱性；`ci.yml` 与 `e2e.yml` 共享按钉位寻址的完整产物缓存，代价是必须在两个 workflow 与守卫测试中维持零 `restore-keys` 与完整缓存路径清单。
- `pnpm typecheck` 并发检查 5 个独立工程、`pnpm check` 与 `pnpm check:ci` 去除冗余 `build` 与 `probe:gates`，代价是并发 `tsc` 进程内存峰值略升，且单独校验测试时仍需经 `pnpm test` 触发前置 `build`（`checks/test/run.ts` 自带陈旧度硬阻断）。

## Testing

- [`tests/checks/vendor-artifacts.test.ts`](../../../tests/checks/vendor-artifacts.test.ts)：覆盖 workspace 枚举、`main`/`types`/`bin`/多条件 `exports`/`apps/web` `dist`、`node-api` 与 `static-musl` Linux `prebuilds.json` 边界、阶段过滤、空扫描与缺失 `vendor/dsh` fail-closed，以及 `ci.yml`/`e2e.yml` 无条件接线守卫；
- [`tests/checks/vendor-artifact-cache.test.ts`](../../../tests/checks/vendor-artifact-cache.test.ts)：覆盖 `ci.yml` 与 `e2e.yml` 的 `setup-node` 双 lockfile 缓存键、`actions/cache@v4` 精确 key、禁 `restore-keys`、完整缓存路径（含 `vendor/*/lib` 与印记）及前置顺序守卫；
- [`tests/checks/ci-trigger-surfaces.test.ts`](../../../tests/checks/ci-trigger-surfaces.test.ts)：守卫 `e2e.yml` 仅限 `schedule` + `workflow_dispatch` 且保留 preflight，`ci.yml` 保留 `push` + `pull_request`；
- [`tests/checks/vendor-stamp-and-typecheck.test.ts`](../../../tests/checks/vendor-stamp-and-typecheck.test.ts)：覆盖 `vendor-stamp.ts` 严格解析与全字段匹配、`launch-mode.ts` 的 `stampSha` 优先级、`checks/verify/typecheck.ts` 并发保序与 fail-closed，以及 `package.json` 去重契约。
