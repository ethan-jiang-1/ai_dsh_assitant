# 测试与最小可信证据地图（V2）

> 原则：每次垂直切片只跑能为本次改动变红的最小检查；阶段收口前必须跑满收尾地板 `pnpm check`。

## 一、五层测试面

| 目录 | Lane | 测什么 | 命令 |
|---|---|---|---|
| `tests/core/*.spec.ts` | `spec` | `cabinet-core` 零依赖纯核（安全边界 FS、混沌解析、名册/6 步轮转、文件脑/冲突冻结、Lite-IFC/离线算术、确定性核验与交付读取） | `pnpm test:spec` |
| `tests/host/*.spec.ts` | `spec` | 真实 Cordis 宿主与认证路由集成测试（双防线硬拒、冻结快照、按档工具、`cabinet_ask` 防死锁、6 步轮转与 `/api/cabinet.*`） | `pnpm test:spec` |
| `tests/client/*.spec.ts` | `spec` | 浏览器原生槽位组件（侧栏头像/悬停/轮转菜单、`Cabinet` 主面板、两阶段右栏 `SourceLinkedReader` 与 `MarkdownSafe`） | `pnpm test:spec` |
| `tests/composition/*.spec.ts` | `spec` | 构建后 `lib/` 自闭性、运行态导出与 classic-script 校验 | `pnpm test` |
| `tests/checks/*.test.mjs` | `checks` | 16 条 V2 机械门禁负例控制（prove-it-red）与 `bootstrap.mjs` / 发布形状纯逻辑 | `pnpm test:checks` |

## 二、改动面 → 最小可信证据速查

| 改动面 | 最小必跑命令 |
|---|---|
| `packages/cabinet-core/**` | `pnpm typecheck && pnpm build && pnpm test:spec` |
| `packages/dsh-smart-assistant/src/**` | `pnpm typecheck && pnpm build && pnpm test && pnpm verify` |
| `cordis.patch.yml` / `tools/dev/overlays/**` | `pnpm verify` + 必要时 `pnpm release-smoke` |
| `checks/**` / `tools/**` / `bootstrap.mjs` | `pnpm typecheck && pnpm test:checks && pnpm verify` |
| `docs/**` / `notes/**` / `presets/assistant/skills/**` | `pnpm verify` |
| 发包 / 阶段收尾 | `pnpm check` +（需要时）`pnpm export-dist` / `pnpm release-smoke` |
