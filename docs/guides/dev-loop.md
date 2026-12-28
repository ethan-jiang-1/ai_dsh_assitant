# 日常开发环、构建管线与入库边界（V2）

## 一、构建与类型检查彻底解耦

- **`pnpm typecheck`（纯 `--noEmit`）**：先过 `vendor-artifacts` 全树前置校验，再由 [`checks/verify/typecheck.ts`](../../checks/verify/typecheck.ts) 以有界并发池（默认上限 `2`，可用 `ASSISTANT_TYPECHECK_WORKERS` / `ASSISTANT_TOOL_WORKERS` 覆写，并下调调度优先级）检查纯核独立程序 `packages/dsh-smart-assistant/tsconfig.core.json`、`packages/dsh-smart-assistant`（host + client）、`tsconfig.test.json` 与统一全严格的 `tsconfig.scripts.json`（含 `bootstrap.mjs` 的 `checkJs`），**绝不向 `lib/` 发射或覆盖文件**（因 `tsconfig.scripts.json` 覆盖的 `checks/eval` 消费构建产物，干净 clone 首次单跑 `pnpm typecheck` 前须先跑一次 `pnpm build`）。
- **`pnpm build`（双端 `tsdown`）**：
  1. Node 端（[`packages/dsh-smart-assistant/tsdown.node.config.ts`](../../packages/dsh-smart-assistant/tsdown.node.config.ts)）：打包 `src/index.ts` 与 `src/roster.ts`，纯核 `src/core` 经相对导入被 `tsdown` 默认打包，代码与 `.d.ts` 完整自闭进 `lib/`；
  2. Browser 端（[`packages/dsh-smart-assistant/tsdown.config.ts`](../../packages/dsh-smart-assistant/tsdown.config.ts)）：将纯 ESM `src/client/index.ts` 与 `*.module.css` / `theme-surface.css?inline` 经 `lightningcss` 编译并以 `window.__ModuleLoader__.load(...)` CJS 工厂打包为单文件 `lib/client/index.js`（零 sourcemap）。
- **新鲜度门禁（Gate 7）**：[`checks/gates/build-freshness.ts`](../../checks/gates/build-freshness.ts) 将双端 `tsdown` 重建到 `runtime/tmp/verify-bundle/` 并与 `lib/` 逐字节比对。

## 二、两个 tsconfig 解析入口

- 编译与门禁索引：[`tsconfig.base.json`](../../tsconfig.base.json) 提供严格编译基线与直接导入 `@deepseek-ai/*` 的源码索引（由 Gate 6 双向校核无缺失、无死映射），`packages/dsh-smart-assistant/` 拆分为 [`packages/dsh-smart-assistant/tsconfig.host.json`](../../packages/dsh-smart-assistant/tsconfig.host.json)（Node 宿主）与 [`packages/dsh-smart-assistant/tsconfig.client.json`](../../packages/dsh-smart-assistant/tsconfig.client.json)（DOM + React TSX + CSS Modules，[`packages/dsh-smart-assistant/tsconfig.json`](../../packages/dsh-smart-assistant/tsconfig.json) 为 Solution Root）；`pnpm typecheck` 经 `node_modules/@deepseek-ai/*` 消费 `bash tools/dev/prepare.sh` 产出的声明产物，避免把 `vendor/dsh` 源码直接拉入本仓严格检查；
- 运行期自动生成：[`tsconfig.tsx.json`](../../tsconfig.tsx.json)（由 `pnpm gen-paths` 从 `vendor/dsh` 生成，供 `tsx` 源码启动与 Vitest 复用）；根 [`tsconfig.json`](../../tsconfig.json) 作为 Solution Root 通过 `references` 联动包、测试与脚本配置，供 `oxlint --type-aware` 解析类型感知上下文。

## 三、Dev Overlay（profile 用户层零写入）

`tools/dev/setup.sh` 从 [`tools/dev/overlays/profile-patch-dev.yml`](../../tools/dev/overlays/profile-patch-dev.yml) 与随包唯一正本 [`packages/dsh-smart-assistant/headless.patch.yml`](../../packages/dsh-smart-assistant/headless.patch.yml) 生成 `$DSH_HOME/dev-overlay-<profile>.yml`，由 `tools/dev/dsh.ts` 以 `--patch` 注入，不污染 profile 用户层。需要临时挂载 DSH 原生开发者工具（[`tools/dev/overlays/debug.overlay.yml`](../../tools/dev/overlays/debug.overlay.yml)）时，使用 `pnpm start -- --debug`（详见 [`docs/guides/run-ops.md`](run-ops.md) §二）。

## 四、入库边界

- **入库**：源码、测试、门禁、现态文档、`_dist/README.md`、`tsconfig.tsx.json`（受 Gate 6 新鲜度守护）；
- **永不入库（`.gitignore`）**：`packages/dsh-smart-assistant/lib/`、`runtime/`、`node_modules/`、`.env.local`、`*.tgz`、`*.tsbuildinfo` 以及 `_dist/` 下全部 `pnpm export-dist` 生成产物（含安装手册与 `.build.json`）。

## 五、Node 模块编译缓存与运行时基线

- **CI**：`.github/workflows/ci.yml` 与 `.github/workflows/e2e.yml` 在 `actions/checkout@v4` 后、`pnpm/action-setup@v4` 前将 `NODE_COMPILE_CACHE` 重定向至 `${{ runner.temp }}/node-compile-cache`（不做 `actions/cache` 持久化）；
- **本地**：仓根 `.envrc`、[`tools/dev/env.sh`](../../tools/dev/env.sh) 与 [`tools/dev/compile-cache.ts`](../../tools/dev/compile-cache.ts) 仅在 `NODE_COMPILE_CACHE` 未定义时补默认 `${XDG_CACHE_HOME:-$HOME/.cache}/node-compile-cache`（不预建目录、不覆写显式设置或 `""` 停用、尊重 `NODE_DISABLE_COMPILE_CACHE`），避免缓存随 `TMPDIR` 碎片化落进 `runtime/tmp/`；
- **Node 版本**：本地与 CI 统一维持 Node 24.x（取舍与重评条件见 [Node 模块编译缓存落地与 Node 24 维持策略](../../notes/implemented/process/2026-12-27-node-compile-cache-and-node24-policy.md)）。

## 六、改前 ADR 查验与跨库开发会话边界

- **改代码/方案前先过 ADR 三步找法**：顺读受影响域 `docs/` 合同直链的 `notes/implemented/` 与 `notes/rejected/`，扫 `notes/rejected/` 目录与 `_backlog/triggers.md`，必要时在活跃 `notes/` 默认范围检索（仓根 `.rgignore` 自动排除 `notes/archived/` 与 `_backlog/_archive/`）。
- **跨库开发会话边界**：跨库任务必须在目标仓库对应的 workspace 下开会话，写根由会话创建时的 `header.cwd` 固定；原因与验证证据见 [跨库任务在目标库开会话](../../notes/implemented/process/2026-12-01-cross-repo-audit-workspace-root.md)。
