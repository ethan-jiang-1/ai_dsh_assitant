# `packages/dsh-smart-assistant/AGENTS.md`（V2）

> 本包是 V2 对外分发的极薄 DSH 插件壳与客户端槽位 UI。全仓常驻规则见 [`../../AGENTS.md`](../../AGENTS.md)，单包职责切分与镜像对照见 [`../README.md`](../README.md)，终端用户安装契约见 [`README.md`](README.md)。以下仅记本包独有的施工约束。

## 本包独有约束

1. **Host 拆行保活 Headless**：通用逻辑放 `src/index.ts`（`cabinet-host`），Web 专有根会话/日程/认证路由桥放 `src/roster.ts`（`cabinet-roster`，Headless overlay 显式 `disabled: true`）。
2. **插件入口纯具名导出（绝不 `export default`）**：宿主 `src/index.ts` / `src/roster.ts` 与客户端纯 ESM `src/client/index.ts` 均只具名导出协议符号（宿主 `name` / `inject` / `apply`，可选 `Config`；客户端 `inject` / `apply`，可选 `name` / `Config` / `reusable`），**绝不 `export default`**——`Loader.unwrapExports` 偏取 `.default`，两份定义会在生产与测试间漂移（`vendor/dsh` postmortem 0001；门禁 2 + `tests/composition/v2-bundle.spec.ts` 硬守）。
3. **双端 `tsdown` 自闭构建与发包隔离**：`pnpm build` 经 `tsdown.node.config.ts`（`tsconfig.host.json`）以相对导入打包 `src/core` JS/`.d.ts`（门禁 12 守发布闭合），经 `tsdown.config.ts`（`tsconfig.client.json`）编译 `src/client/index.ts` 与 `*.module.css` 并封装为 `__ModuleLoader__.load` 工厂产物 `lib/client/index.js`；`pnpm typecheck` 分别校核 `tsconfig.host.json` 与 `tsconfig.client.json`（纯 `--noEmit` 不碰 `lib/`）；随 npm tarball 分发的 [`README.md`](README.md) 严禁指向 `_backlog/`、仓内 `notes/` 或跳出包根（`../`）的相对链接（门禁 14 硬守）。
4. **改包前先过域合同与已否决禁区（ADR 三步找法）**：动宿主、槽位、预设、构建或安全守卫前，先顺读受影响域合同（[`docs/README.md`](../../docs/README.md)）直链的 `notes/implemented/` 与 `notes/rejected/`（[`notes/rejected/AGENTS.md`](../../notes/rejected/AGENTS.md)），核对是否踩中已否决路线或满足重启条件。
5. **Headless 整行替换与 persona 单源**：DSH 的 `- id:` patch 整块替换目标行的 `config`，不是深合并；[`headless.patch.yml`](headless.patch.yml) 只用于新建 Headless profile，已有自定义 profile 必须逐键保留。通用 persona 的唯一可编辑源是 [`personas/general.md`](personas/general.md)，改后运行 `pnpm gen-personas`；core 与 headless 的两份 YAML 标量块由 Gate 8 判 freshness，禁止手改副本。
