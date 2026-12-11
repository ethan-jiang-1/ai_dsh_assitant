---
topic: Developer tools / Computer use 的源码机制，以及它们和本仓自研诊断面各自管什么
intent: 把第一份材料里「贴三行就能用」的推断改成带行号的源码事实：挂载条件、与现行禁用行的关系、自研面不被替换的部分、门禁扫到哪里
---

# 原生实验面与自研诊断面：源码对照

第一份材料定位了两个设置页条目的包名和官方 patch 行。这一份补上这些行在本仓现行组合里实际会发生什么。证据来自本仓锁定的 `vendor/dsh` `0.2.2-rc.5` 源码与 `packages/dsh-smart-assistant/cordis.patch.yml`，不改 `vendor/dsh`。

## 1. Computer use：官方三行贴上去，工具不会挂到当前席位

官方 bundle patch 是 [`vendor/dsh/packages/experimental/cua-bundle/cordis.patch.yml`](../../../vendor/dsh/packages/experimental/cua-bundle/cordis.patch.yml) 全文 10 行：`cua-provider-registry`（`@deepseek-ai/dsh-computer-use`）、`cua`（`@deepseek-ai/dsh-experimental-cua-macos`，`agentPreset: ptc`，非 darwin 禁用）、`ui-cua`（`@deepseek-ai/dsh-cua`）。

三个包各自的职责：

| 行 | 包 | 实际做的事 |
|---|---|---|
| `cua-provider-registry` | `@deepseek-ai/dsh-computer-use` | 提供 `computerUse` 服务（具名 provider 注册表）。`cua-macos` 的 `inject` 第一项就是 `computerUse`（[`cua-macos/src/index.ts:32`](../../../vendor/dsh/packages/experimental/cua-macos/src/index.ts) ）。缺这一行，后面的插件起不来。 |
| `cua` | `@deepseek-ai/dsh-experimental-cua-macos` | 准备 macOS native helper，再调 `@deepseek-ai/dsh-cua` 的 `installCua`（同文件 `:6`、`:66-89`）。工具注册发生在 `installCua` 里，不在这个文件里。 |
| `ui-cua` | `@deepseek-ai/dsh-cua` | 宿主 `apply()` 是空函数，只作客户端面的插件标记（[`cua/src/index.ts:415`](../../../vendor/dsh/packages/experimental/cua/src/index.ts) ）。面板在 `src/client/mount.ts`，运行时 `inject` 为 `remote` / `slots` / `locale` / `configForms`。 |

工具什么时候进 agent，看 `installCua` 而不是看设置页文案：

```382:388:vendor/dsh/packages/experimental/cua/src/index.ts
    if (config.agentPreset === false) register(ctx)
    else {
      const consumer = ctx.inject(['agentPresets'], async (presetCtx) => {
        const scopes = new Map<Agent, Scope>()
        const sync = async (agent: Agent): Promise<void> => {
          const previous = scopes.get(agent)
          if (presetCtx.agentPresets.composedPreset(agent.ctx) !== config.agentPreset) {
```

`agentPreset` 的 schema 默认值就是 `'ptc'`（[`cua/src/config.ts:7`](../../../vendor/dsh/packages/experimental/cua/src/config.ts) ）。官方行写死 `ptc`，效果与默认相同：只有当前组合预设等于 `ptc` 的 agent 才会 `tools.register` + 写入 computer-use prompt。`agentPreset: false` 是源码里的另一条路：工具直接注册到宿主 context，不看预设。

这不是「必须装上 `@deepseek-ai/dsh-tool-executor-ptc`」。比的是 `composedPreset` 的 id。`preset-ptc` 那一行本身是 `@deepseek-ai/dsh-agent-preset`，`config.id: ptc`，里面才插 `dsh-workflow-ptc` 与 `dsh-tool-executor-ptc`（[`vendor/dsh/packages/bundle/web-app/presets/ptc.patch.yml:5-10`](../../../vendor/dsh/packages/bundle/web-app/presets/ptc.patch.yml) ）。

本仓核心 patch 把这条路关死了：

- [`cordis.patch.yml:288-289`](../../../packages/dsh-smart-assistant/cordis.patch.yml) `preset-ptc` `disabled: true`（同时禁用 `preset-standard` / `preset-minimal` / `preset-cordis`）。预设插件不启动，注册表里没有 id `ptc`。
- 同文件 `:319-321` 默认预设是 `cabinet-general`。
- 同文件 `:361-362` `ui-agent-preset` `disabled: true`。设置页那句「切到 PTC」没有入口。

所以：在现行核心 patch 之上只加官方三行，`composedPreset` 永远不会是 `ptc`，`register` 不会跑。第一份材料写的「开了还要显式切 PTC」低估了现状：用户切不了。

dev overlay 若要让工具真出现，只有两条源码支持的路，都还没做：

1. 同一份 dev overlay 里把 `preset-ptc` 设回 `disabled: false`，并给一个能选中它的入口（`ui-agent-preset` 也被禁用了）。这会把编程预设带回开发态，与产品「桌面用户不要误选编程预设」的覆盖理由相反，只适合 `--debug` 这档。
2. 把 `cua` 行的 `agentPreset` 设成 `false`。工具挂到宿主 context，`cabinet-general` 也看得到。prompt 里仍会在 `ctx.get('ptcRuntime')` 存在且 `retainsState` 时附上 PTC bridge 片段（[`cua/src/index.ts:367-375`](../../../vendor/dsh/packages/experimental/cua/src/index.ts) ）；预设被禁用时这段通常不出现，工具本身仍注册。

权限插件不是前提。核心 patch `:355-359` 禁用了 `ui-permission` 与 `permission`。CUA 用自己的 `CuaPermissionStore`（[`cua/src/index.ts:18`](../../../vendor/dsh/packages/experimental/cua/src/index.ts) ），系统授权走 native helper 的辅助功能 / 屏幕录制，不走这两行。禁用它们不会阻止 `installCua`。

另外两个包不在设置页这三行里，不要当成 Computer use 开关的一部分：

- `@deepseek-ai/dsh-experimental-computer-use-cua-driver-native`：把 Cua Driver 的 native npm SDK 嵌进来当 provider。
- `@deepseek-ai/dsh-experimental-computer-use-cua-driver-mcp`：走已经安装好的 Cua Driver MCP 可执行文件。

它们是另一条 provider 实现，不在 `cua-bundle` 的 patch 里。

官方三行和 `agentPreset: false` 加绝对 `helperPath` 都跑过 `--dump-config`（Node 24）。官方三行进了组合配置，`preset-ptc` 仍是 `disabled: true`。没有建会话核对工具列表，也没有在页面上点开面板。`ui-cua` 的客户端清单声明依赖 `@deepseek-ai/dsh-client-ui-plugin-manager` 等包（[`cua/package.json:166-177`](../../../vendor/dsh/packages/experimental/cua/package.json) ）；运行时 inject 并不含 `permission`。设置页两块槽 `plugins.bundle.config` 与 `plugins.bundle.activation` 只由 `ui-plugin-manager` 声明（[`ui-plugin-manager/src/client/index.ts:142-143`](../../../vendor/dsh/packages/client/ui-plugin-manager/src/client/index.ts) ），而该行在核心 patch 里是禁用的。`slots.inject` 在槽未声明时一直等待，不抛错（[`ui-renderer/src/client/registry.ts:209-238`](../../../vendor/dsh/packages/client/ui-renderer/src/client/registry.ts) ），所以这两块不会出现。输入框授权条走 `conversation.composer`，不依赖这个插件。

## 2. Developer tools：三行已经在 `--debug`，且不撞被禁用的设置页行

[`tools/dev/overlays/debug.overlay.yml`](../../../tools/dev/overlays/debug.overlay.yml) 已经插入 inspector（`captureFetch: true`）、session-inspector、client-ui-stats，并把 `ui-trajectory` 设回启用、打开 `cabinet-host.config.diagnosticsCommand`。[`tools/dev/start.sh:55`](../../../tools/dev/start.sh) 把 `pnpm start -- --debug` 映射成这份 overlay 的绝对路径 `--patch`。文件头仍写着旧用法 `pnpm start --fresh -- --patch …`，与脚本不一致。

三个客户端各挂各的槽，都不读被禁用的导出 / 插件清单：

| 包 | 运行时 inject | 挂在哪 |
|---|---|---|
| inspector 客户端 | 空数组（[`inspector/src/client/plugin.ts:44`](../../../vendor/dsh/packages/experimental/inspector/src/client/plugin.ts) ） | 宿主把 Chrome DevTools 挂在 `/inspector/devtools`（[`inspector/src/host/plugin.ts:18`](../../../vendor/dsh/packages/experimental/inspector/src/host/plugin.ts) ）。`captureFetch` 默认 `true`（[`bridge/controller.ts:141`](../../../vendor/dsh/packages/experimental/inspector/src/host/bridge/controller.ts) ）。 |
| session-inspector | `slots` `locale` `sessions` `uiSession` `uiConversation` `sidebarRightTabs`（[`session-inspector/src/client/index.ts:10`](../../../vendor/dsh/packages/experimental/session-inspector/src/client/index.ts) ） | 右侧栏 tab（[`views/index.ts:28`](../../../vendor/dsh/packages/experimental/session-inspector/src/client/views/index.ts) ）。不依赖 `session-log-download` 或 `ui-settings-session-log`。 |
| client-ui-stats | `slots` `sessions` `uiConversation` `locale`（[`client-ui-stats/src/client/index.ts:29`](../../../vendor/dsh/packages/experimental/client-ui-stats/src/client/index.ts) ） | `conversation.view` 槽，id `stats`，order 40（同文件 `:75-78`）。与 `ui-trajectory` 是并列视图，不是包含关系。 |

核心 patch 继续禁用 `ui-settings-plugin-inventory`（`:376`）、`ui-settings-session-log`（`:394`）、`session-log-download`（`:397`）。`--debug` 不会把它们打开。Session Inspector 不等于恢复 `/export`。

真身路径：`@deepseek-ai/dsh-experimental-client-ui-stats` 在 [`vendor/dsh/packages/experimental/client-ui-stats/`](../../../vendor/dsh/packages/experimental/client-ui-stats)，不在 `packages/client/ui-stats`。第一份材料 §1.3 那一行已改。

Node 24 下对这份 overlay 跑过 `--dump-config`，三个 inspector 行能被组合解析。短暂启动在 web 地址之前打印了 `dsh inspector: devtools://…`（[`inspector/src/host/plugin.ts:169`](../../../vendor/dsh/packages/experimental/inspector/src/host/plugin.ts) ），宿主 `apply` 已经执行。浏览器侧栏没有点开。这三个包不在 `vendor/dsh/node_modules`；当前 `pnpm dsh` 因为 vendor `lib/` 旧于 pin 而走源码，`tsx` 读 `tsconfig.tsx.json` 的 paths 才找得到它们。从已构建的 `lib/` 启动不会设这条映射。profile 的 `package.json` 只依赖 `dsh-smart-assistant`，实验包不进 profile 自己的 `node_modules`。

## 3. 和自研面各管一段，不替换

| 面 | 谁 |
|---|---|
| 浏览器 Toast / alert / console 黑匣子，`[dev:<port>]` | `@dsh-dev/tab-diag`，[`tools/dev/overlays/profile-patch-dev.yml`](../../../tools/dev/overlays/profile-patch-dev.yml) 经 `setup.sh` 进每次 dev 启动。Tier 0，不进 `--debug`。 |
| Cordis 树的可选查询 | [`tools/dev/dev-probe-core.ts:571-610`](../../../tools/dev/dev-probe-core.ts) 在 inspector 已挂载时，走 WebSocket `DSHInspector.getCordisTree`（`/inspector/devtools/cdp`）。自研探针消费原生面，不重做一份。 |
| 逐 turn / 逐 step 的上下文体积、TTFT、缓存 | 只有 `client-ui-stats`。 |
| TTFT / Decode / Tool 时间轨 | 原生 `ui-trajectory`。核心默认禁用，`--debug` 单独解禁。不是实验包。 |
| 柜台诊断命令 | `cabinet-host.config.diagnosticsCommand`，只在 `--debug` overlay。原生 inspector 不提供这条。 |
| 离线重建与产品旅程 CDP | [`probes/diagnose/`](../../../probes/diagnose)、[`probes/cdp/`](../../../probes/cdp)。它们查产品行为，不查 Cordis DevTools。 |

`@dsh-dev/tab-diag` 留在每次 dev 启动里。inspector 是可选的 `--debug` 档。把三行搬进 `profile-patch-dev.yml` 会让 `captureFetch` 默认抓请求，第一份材料的保守选择仍然成立。

## 4. 官方可选 bundle 不止这两个

设置页能切的可选清单在 [`vendor/dsh/packages/util/official-bundles/src/bundles.ts:56-73`](../../../vendor/dsh/packages/util/official-bundles/src/bundles.ts) 的 `OPTIONAL_BUNDLES`：除本题的 inspector-profile 与 cua-bundle 外，还有 session-search、ralph、terminal、badge-skill、session-titles、voice-input、cot-translation、auto-review、liveshare、plugin-market、tool-worktree、forge、deepseek-chat-import、personalized-recommendations。退役的有 `dsh-experimental-schedule-bundle` 与 `dsh-experimental-agent-team-profile`（同文件 `:37-41`）。

本题只回答设置页那两个条目。其余可选项不进核心 patch，也不进现有 dev overlay。`@deepseek-ai/dsh-tool-session-query` 已经在 Gate 8 denylist 里，不因这次改判。

## 5. 门禁实际扫到哪

[`checks/gates/composition.ts:73-82`](../../../checks/gates/composition.ts) 的 `FORBIDDEN_CORE_PACKAGES` 有 8 个名字，不含 inspector 三件套、`dsh-computer-use`、`dsh-experimental-cua-macos`、`dsh-cua`。循环只对 `patchText`（核心 `cordis.patch.yml`）做 `includes`（同文件 `:180-184`）。`headlessText` 会被解析（`:198-200`），但不进这个 denylist。

本仓 `cordis.patch.yml` 与 `headless.patch.yml` 目前都没有这些包名。「发布不依赖」仍是结构事实，不是机械守卫。

第一份材料 §3.3 的「前缀通杀」不够：`@deepseek-ai/dsh-computer-use` 与 `@deepseek-ai/dsh-cua` 没有 `-experimental-` 前缀。要守住这次的六个包，名字得进 denylist；前缀只能当额外的网。扫描面若要盖住无头面，得把 `headless.patch.yml` 算进去。这仍是落点，不是本次的改动。

## 6. 本次仍然没做的事

- 没有把 CUA 三行写进任何 overlay，也没有对它们跑 `--dump-config` 或打开页面。
- 没有改 Gate 8，没有改核心 patch，没有建 issue / bug 卡。
- 没有改 `vendor/dsh`。
