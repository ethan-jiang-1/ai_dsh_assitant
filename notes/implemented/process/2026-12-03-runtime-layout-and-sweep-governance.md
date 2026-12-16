# Agent Note: `runtime/` 四分区生命周期与 `pnpm sweep` 分级清扫

Status: implemented

## Problem

仓库早期通过硬规则（现 `AGENTS.md` 硬规则 2 与 9）和门禁 9/10（`checks/gates/safety-isolation.ts`）解决了「不碰日常 `~/.dsh`、不写仓外 `/tmp/`」的输入边界，却没有规定数据进入 `runtime/` 之后的分区语义与退出机制：

1. **活账本混入临时目录**：`pnpm start` 的存活实例账本（`tools/dev/instance.ts`、`tools/dev/start.sh`）最初写在 `runtime/tmp/start/`，`tools/maintenance/sweep.ts` 只能靠硬编码白名单保护它，`runtime/tmp/` 因此无法做到「随时可整清空」；
2. **`runtime/tmp/` 根层平铺大杂烩**：工具固定槽、测试夹具（`tests/host/helpers/real-cabinet-harness.ts`、`tests/core/safety-chaos.spec.ts`）、发布冒烟残空目录以及人工/Agent 临时排查的 `.log`/`.txt`/`.bak` 散文件混在同一层级；
3. **二级目录黑洞**：`tools/maintenance/sweep.ts` 仅扫描 `runtime/tmp/` 直接子项，导致 `vitest/`（每次测试刷新父目录 mtime 且 `checks/test/preload.ts` 在 worker 非正常退出时留下大量 `assistant-test-home-*` 空目录）和 `chrome-profile/`（`probes/cdp/cdp-driver.ts` 仅在 `settle()` 删除而 `close()` 不删）长期无法被正常窗口期回收；
4. **缺少规程与单测覆盖**：`runtime/reports/` 没有轮替清理出口，且 `tools/maintenance/sweep.ts` 缺少对应的策略测试。

## Decision

把 `runtime/` 的治理从「只管进、不管出」收敛为按**生命周期与可删性**划分的四分区契约与分级清扫机制（现行操作规范见 [运行与排障手册](../../../docs/guides/run-ops.md)）：

1. **顶层四分区定死**：
   - `runtime/harness-home/`：持久隔离开发态 DSH home（`tools/dev/home.ts`），`pnpm sweep` 永不触碰；
   - `runtime/state/`：运行中控制面账本（`tools/dev/instance.ts` 与 `tools/dev/start.sh` 的 `start/` 迁入 `runtime/state/start/`），与可删临时产物彻底隔离；
   - `runtime/reports/`：可审阅的离线验收与覆盖率报告（`checks/eval/run.ts`、`vitest.config.ts`），独立按保留份数清理；
   - `runtime/tmp/`：**100% 纯临时、可随时回收的 scratch 根**，不再保留任何受保护目录豁免。

   **2026-12-16 扩展**：新增第五个顶层区 `runtime/e2e/`（测试世界的持久 `home/` 与自动化 `runs/`），由 [`tools/dev/e2e-world.ts`](../../../tools/dev/e2e-world.ts) 独占，`pnpm e2e:clean` 清理，`pnpm sweep` 不触碰；原四区的语义与清扫规则不变。理由与备选见 [E2E / 探针测试数据独占 runtime/e2e/ 测试世界](../testing/2026-12-16-e2e-test-world-isolation.md)。
2. **`runtime/tmp/` 强制二元分域、单一真源注册表与 Gate 10 守门**：
   - `tools/dev/tmp.ts` 持有唯一权威注册表 `RUNTIME_TMP_BUCKETS`（声明顶层允许槽位及其清扫展开深度），创建端 `tmpDir(purpose)` 拒绝未登记的顶层目录名，清扫端 `tools/maintenance/sweep.ts` 直接导入同一份 `RUNTIME_TMP_BUCKETS`，消灭创建/清扫两份清单漂移；
   - Gate 10（`checks/gates/safety-isolation.ts`）除禁止 `/tmp/` 与 `os.tmpdir()` 外，同时禁止 `checks/`、`probes/`、`tools/` 下非基础设施脚本手拼 `join(..., 'runtime', 'tmp', ...)` 绕过 `tools/dev/tmp.ts`；
   - 人工与 Agent 的一次性排查、日志、对比脚本一律进 `runtime/tmp/scratch/<topic>/`（[`tools/dev/tmp.ts`](../../../tools/dev/tmp.ts) 提供 `scratchDir(topic)`）；
   - 测试与 CDP 泄漏源同步封口：[`checks/test/run.ts`](../../../checks/test/run.ts) 在每轮结束兜底回收超时遗留的 `assistant-test-home-*` 空目录；[`tests/host/helpers/real-cabinet-harness.ts`](../../../tests/host/helpers/real-cabinet-harness.ts) 与 [`tests/core/safety-chaos.spec.ts`](../../../tests/core/safety-chaos.spec.ts) 收进 `vitest/`；[`probes/cdp/cdp-driver.ts`](../../../probes/cdp/cdp-driver.ts) 在 `close()` 与 `exit` 兜底回收 `profileDir`，[`probes/cdp/webui-frozen-journeys.ts`](../../../probes/cdp/webui-frozen-journeys.ts) 改用 `settle()` 退场。
3. **`tools/maintenance/sweep.ts` 升级为容器展开 + 分级清扫（配单测 [`tests/checks/sweep.test.ts`](../../../tests/checks/sweep.test.ts)）**：
   - 对多跑次容器桶（`vitest/`、`evals/`、`scratch/` 展开 1 层；`cdp/`、`release/` 展开 2 层）按各自子项单独判定 mtime 与 `lsof`，删后自动修剪空父容器；
   - 提供确定命令档位：`pnpm sweep`（dry-run）、`--apply`、`--scratch`、`--all-tmp` 与 `--reports [--keep-reports N]`，保留 `lsof` fail-closed 防误删。

## Alternatives considered

**继续把 `start/` 留在 `runtime/tmp/start/` 并依赖白名单** —— 否决。白名单让 `runtime/tmp/` 无法保持「任何时候整目录清空都不影响开发态控制面」的简单不变量，后继者看到 `tmp/` 下有受保护文件会继续往 `tmp/` 塞半持久状态。

**用 `find -mtime` 全树无差别清扫 `runtime/tmp/` 全部叶文件** —— 否决。一个单次运行目录（如 `ux-walk/run-*` 或 `build-check/`）内部某些只读文件可能较旧而整个目录仍作为一份取证整体存在，按文件拆删会破坏目录完整性；按**容器桶声明展开深度**清扫才能保持每个 run 目录作为原子清理单元。

**在 `checks/test/preload.ts` 里挂载 `SIGTERM`/`SIGINT` 退出钩子或直接 `import('vitest')`** —— 否决。`tsconfig.scripts.json` 校验 `checks/**/*.mjs` 时不带 `vitest` 类型解析，且在测试 worker 里接管信号监听器容易改变测试本身的信号语义；改由外层 [`checks/test/run.ts`](../../../checks/test/run.ts) 在 `finally` 兜底清扫超龄空目录更安全。

## Consequences

- `runtime/tmp/` 的状态语义完全干净：所有字节均可在无活跃 `lsof` 句柄时安全回收，开发与排查产生的新增垃圾统一落 `runtime/tmp/scratch/<topic>/`。
- 新增 [`tests/checks/sweep.test.ts`](../../../tests/checks/sweep.test.ts) 纳入 `checks` 车道，保护 `tmp.ts` 命名约束、`sweep.ts` 容器展开、空目录修剪、报告轮替与 fail-closed 拒删边界。
- 历史遗留的旧 `runtime/eval/domain/` 与陈旧 `runtime/tmp/` 杂项在迁移后一次性回收，不再靠人工逐目录猜能不能删。
