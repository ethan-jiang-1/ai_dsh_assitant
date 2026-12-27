---
status: 已结
opened: 2026-12-27
---

# 收口：消化 NODE_COMPILE_CACHE 落地指导原则并固化 Node 24 策略

> 立卡：2026-12-27 ｜ 状态：已结 ｜ 毕业：做现在 ｜ 审查：agent — 已核对 workflow 注入顺序、三层不预建不覆写语义、负控单测、缓存落盘与 `runtime/tmp` 零泄漏及全量门禁 ｜ 去向：[Node 模块编译缓存落地与 Node 24 维持策略](../../../notes/implemented/process/2026-12-27-node-compile-cache-and-node24-policy.md) ｜ 可关闭：是

## 外部结果三要素

- **触发**：导入 `/tmp/node-compile-cache-adoption-guide.md`，经实盘核查发现本仓未配置 `NODE_COMPILE_CACHE`，`pnpm` / `tsc` 自动启用缓存后因 `TMPDIR` 重定向而在 `runtime/tmp/node-compile-cache/` 与 `runtime/tmp/vitest/node-compile-cache/` 产生碎片化未登记缓存，同时本地无 `direnv` 且多个高频启动/校验入口未吃到统一编译缓存。
- **用户得到**：CI 双工作流（`ci.yml` / `e2e.yml`）将 `NODE_COMPILE_CACHE` 重定向至 `${{ runner.temp }}/node-compile-cache`（不做 `actions/cache` 持久化）；本地经 `.envrc` + `tools/dev/env.sh` + `tools/dev/compile-cache.ts` 三层同源注入 `${XDG_CACHE_HOME:-$HOME/.cache}/node-compile-cache`（不预建目录、不覆盖显式设置或置空停用），固化 Node 24 维持策略与 Node 26 重评触发器，并配套机械守卫与负控测试。
- **完成条件**：S1–S5 全部验收通过，实证缓存写入目标目录且不再生成 `runtime/tmp/**/node-compile-cache`，`pnpm typecheck` / `pnpm lint` / `pnpm dup` / `pnpm test:checks` / `pnpm verify` 全绿，本卡与决策 Note 同变更收口归档。

## 已知与未决

- 历史 ADR 与否决边界核对（三步找法）：
  - 已读 [`docs/policy.md`](../../../docs/policy.md) 与 [`notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md`](../../../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md)：该 note 负责 `vendor/dsh` 构建产物按钉位 `actions/cache` 与前置校验，不涉及 `NODE_COMPILE_CACHE`；维持单 `actions/cache` 块不变。
  - 已扫 [`notes/rejected/`](../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../triggers.md)：无否决 `NODE_COMPILE_CACHE` 的禁区，新增 Node 26 重评触发器一行。
  - Node 版本声明现状（`.nvmrc`、双 `package.json` `engines.node`、双 workflow `node-version: '24'`）已对齐指南 §0/§6，本次不改动。

## 方案与取舍

- **CI**：紧接 `actions/checkout@v4` 之后、`pnpm/action-setup@v4` 之前写入 `NODE_COMPILE_CACHE=${{ runner.temp }}/node-compile-cache` 到 `$GITHUB_ENV`；不持久化到 `actions/cache`。
- **本地**：`.envrc` + `tools/dev/env.sh` + 纯 Node 24 `tools/dev/compile-cache.ts` 接入 6 处入口（`tools/dev/dsh.ts`、`checks/test/cpu-budget.ts`、`checks/verify/typecheck.ts`、`checks/release/smoke-helpers.ts`、`probes/cdp/probe-service.ts`、`checks/eval/lib/harness-adapter.ts`）。不预建目录（交给 Node best-effort），绝不覆盖已定义的 `NODE_COMPILE_CACHE`（含 CI 与 `""` 显式停用），不改动 `vendor/dsh/` 与 `packages/dsh-smart-assistant/`。
- **决策记忆**：新建 `notes/implemented/process/2026-12-27-node-compile-cache-and-node24-policy.md`（不撑大现有 CI 产物缓存 note），并在 `docs/policy.md`、`docs/guides/dev-loop.md`、`tools/dev/README.md` 与 `_backlog/triggers.md` 同步。

## 验收标准

1. `ci.yml` 与 `e2e.yml` 均在 `actions/checkout@v4` 后、`pnpm/action-setup@v4` 前注入 `NODE_COMPILE_CACHE=${{ runner.temp }}/node-compile-cache` 到 `$GITHUB_ENV`，且 `actions/cache` 不包含 `node-compile-cache`。（已满足）
2. `.envrc`、`tools/dev/env.sh` 与 `tools/dev/compile-cache.ts` 均遵守「XDG 优先 → `HOME/.cache`、`NODE_COMPILE_CACHE` 已定义（含 `""`）不覆写、`NODE_DISABLE_COMPILE_CACHE` 敬重、不预建目录」。（已满足）
3. 6 处本地 Node 入口接线通过 AST 调用检查与单元/子进程实测（配负控）。（已满足）
4. 实盘清理旧碎片后运行 `pnpm test:checks`、`pnpm dsh --help`、`pnpm verify:fast`：确认 `$NODE_COMPILE_CACHE` 写出缓存文件、`runtime/tmp/node-compile-cache` 与 `runtime/tmp/vitest/node-compile-cache` 不再复生，且关/开对比输出一致。（已满足）
5. `pnpm typecheck`、`pnpm lint`、`pnpm dup`、`pnpm test:checks`、`pnpm verify` 全绿；`vendor/dsh` 洁净；`packages/dsh-smart-assistant/` 零改动。（已满足）

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | CI 双工作流 `ci.yml` / `e2e.yml` 注入 `NODE_COMPILE_CACHE` | 已完成 | `ci.yml:36-37`（`checkout:24` 后、`pnpm/action-setup:40` 前）；`e2e.yml:45-46`（`checkout:37` 后、`pnpm/action-setup:49` 前）；无 `actions/cache` 持久化 |
| S2 | 本地三层注入（`.envrc` + `tools/dev/env.sh` + `tools/dev/compile-cache.ts` 及 6 处入口接线） | 已完成 | `.envrc`、`tools/dev/env.sh`、`tools/dev/compile-cache.ts` 与 `dsh.ts`、`cpu-budget.ts`、`typecheck.ts`、`smoke-helpers.ts`、`probe-service.ts`、`harness-adapter.ts` 全部接线 |
| S3 | 机械守卫与负控测试（`vendor-artifact-cache.test.ts`、`node-env.test.ts`、`compile-cache.test.ts`） | 已完成 | `compileCacheWorkflowProblems` 含缺失/错位/`/tmp`/相对路径/误入 `actions/cache` 负控；`node-env.test.ts` 与 `compile-cache.test.ts`（5/5）全绿 |
| S4 | 决策 Note、现态文档（`policy.md`、`dev-loop.md`、`tools/dev/README.md`）与 `triggers.md` 同步 | 已完成 | 新增 `notes/implemented/process/2026-12-27-node-compile-cache-and-node24-policy.md`，已在 `docs/policy.md`、`docs/guides/dev-loop.md`、`tools/dev/README.md` 与 `_backlog/triggers.md` 同步挂链 |
| S5 | 实证验收（指南 §5 清单、关/开对比）与全量门禁校验 | 已完成 | `dsh --help` 输出一致（off `0.12/0.11/0.11s` vs on `0.11/0.09/0.10s`）；`verify:fast` 均 `17 checks passed`（单次波动 `off=11.67s on=12.72s`，与「`verify` 主要是文件扫描/子进程」相符）；`~/.cache/node-compile-cache` 已落盘，`runtime/tmp/**/node-compile-cache` 零复生；`typecheck` 5/5 (8.29s)、`lint` 0、`dup` 0 克隆、`test:checks` 51 文件 437/437 (43.3s)、`verify` 17/17；`vendor/dsh` 与 `packages/dsh-smart-assistant/` 零改动 |
