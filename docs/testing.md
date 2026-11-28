# 测试与最小可信证据地图（V2）

> 原则：每次垂直切片只跑能为本次改动变红的最小检查；阶段收口前必须跑满收尾地板 `pnpm check`。

## 一、测试分层与车道（`checks/test/run.mjs`）

| 目录 / 模式 | Lane | 测什么 | 命令 |
|---|---|---|---|
| `tests/core/*.spec.ts` | `spec` | `cabinet-core` 零依赖纯核（安全边界 FS、混沌解析、名册/6 步轮转、文件脑/冲突冻结、Lite-IFC/离线算术、确定性核验与交付读取） | `pnpm test:spec` |
| `tests/host/*.spec.ts` | `spec` | 真实 Cordis 宿主与认证路由集成测试（双防线硬拒、冻结快照、工具按档挂载与卸载清理、`cabinet_ask` 防死锁、6 步轮转与 `/api/cabinet.*`） | `pnpm test:spec` |
| `tests/client/*.spec.ts` | `spec` | 浏览器原生槽位组件（侧栏头像/悬停/轮转菜单、`Cabinet` 主面板、两阶段右栏 `SourceLinkedReader` 与 `MarkdownSafe`） | `pnpm test:spec` |
| `tests/composition/*.spec.ts` | `spec` | 构建后 `lib/` 自闭性、根导出收敛与 classic-script 校验 | `pnpm test` |
| `tests/composition/*.e2e.mjs` | `e2e` | **裸 Node ESM**（无 `tsx`、无 Vitest alias）直接 `import()` `lib/index.js` / `lib/roster.js`、核验全部 `@deepseek-ai/*` 运行时导出并挂卸真实 `Context` | `pnpm test:e2e` |
| `tests/checks/*.test.mjs` | `checks` | V2 机械门禁负例控制（prove-it-red，全门禁 + `wiring`）与 `bootstrap.mjs` / 发布形状纯逻辑 | `pnpm test:checks` |

## 二、改动面 → 最小可信证据速查

| 改动面 | 最小必跑命令 |
|---|---|
| `packages/cabinet-core/**` | `pnpm typecheck && pnpm build && pnpm test:spec` |
| `packages/dsh-smart-assistant/src/**` | `pnpm typecheck && pnpm build && pnpm test && pnpm verify` |
| `cordis.patch.yml` / `tools/dev/overlays/**` | `pnpm verify` + 必要时 `pnpm release-smoke` |
| `checks/**` / `tools/**` / `bootstrap.mjs` | `pnpm typecheck && pnpm test:checks && pnpm verify` |
| `docs/**` / `notes/**` / `presets/assistant/skills/**` | `pnpm verify` |
| 发包前验收地板 | `pnpm check && pnpm pack-parity && pnpm export-dist && pnpm release-smoke && pnpm install-parity` |

## 三、开发运行态分叉说明（`tsx` 回落 vs `built` 模式）

- `tools/dev/dsh.mjs`（[`tools/dev/launch-mode.mjs`](../tools/dev/launch-mode.mjs)）默认优先走已构建的 `vendor/dsh/apps/cli/lib/bin.js`（`built` 模式）；若 `vendor/UPSTREAM.md` 比构建产物新或尚未构建，会静默回落 `tsx` 源码模式（通过 `tsconfig.tsx.json` 映射 `@deepseek-ai/*` 到 `src/`，会掩盖 `const enum` 擦除类构建缺陷）。
- 强制验证真实 `built` 运行态时，请使用 `ASSISTANT_DSH_FROM_SOURCE=0 pnpm dsh --profile dev --dump-config` 或直接运行 `pnpm test:e2e` / `pnpm release-smoke`。
