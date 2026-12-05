# `packages/dsh-smart-assistant/AGENTS.md`（V2）

> 本包是 V2 对外分发的极薄 DSH 插件壳与客户端槽位 UI。全仓常驻规则见 [`../../AGENTS.md`](../../AGENTS.md)，双包职责切分与镜像对照见 [`../README.md`](../README.md)，终端用户安装契约见 [`README.md`](README.md)。以下仅记本包独有的施工约束。

## 本包独有约束

1. **Host 拆行保活 Headless**：通用逻辑放 `src/index.ts`（`cabinet-host`），Web 专有根会话/日程/认证路由桥放 `src/roster.ts`（`cabinet-roster`，Headless overlay 显式 `disabled: true`）。
2. **function 插件入口只具名导出**：`src/index.ts` 与 `src/roster.ts` 具名导出 `name` / `inject` / `apply`（可选 `Config`），**绝不 `export default`**——`Loader.unwrapExports` 偏取 `.default`，两份定义会在生产与测试间漂移（`vendor/dsh` postmortem 0001；门禁 2 + `tests/composition/v2-bundle.spec.ts` 硬守）。
3. **双端 `tsdown` 自闭构建与发包隔离**：`pnpm build` 经 `tsdown.node.config.ts` 内联 `cabinet-core` JS/`.d.ts`（门禁 12 禁 `lib/` 残留 `cabinet-core` 导入），经 `tsdown.config.ts` 输出 classic-script IIFE `lib/client/index.js`；`pnpm typecheck` 走纯 `--noEmit` 不碰 `lib/`；随 npm tarball 分发的 [`README.md`](README.md) 严禁指向 `_backlog/`、仓内 `notes/` 或跳出包根（`../`）的相对链接（门禁 14 硬守）。
4. **改包前先过域合同与已否决禁区（ADR 三步找法）**：动宿主、槽位、预设、构建或安全守卫前，先顺读受影响域合同（[`docs/README.md`](../../docs/README.md)）直链的 `notes/implemented/` 与 `notes/rejected/`（[`notes/rejected/AGENTS.md`](../../notes/rejected/AGENTS.md)），核对是否踩中已否决路线或满足重启条件。
