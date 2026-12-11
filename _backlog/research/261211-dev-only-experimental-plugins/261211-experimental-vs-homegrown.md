---
topic: 开发者工具的源码机制，以及它和本仓自研诊断面各自管什么
intent: 把「贴三行就能用」落成带行号的源码事实：挂在哪、和现行禁用行的关系、自研面不被替换的部分、门禁扫到哪里
---

# 原生实验面与自研诊断面：源码对照

> 目标与取舍先看 [我们到底要干什么](261211-what-we-are-doing.md)。这一份只回答：开发者工具这三行在现行幕僚台组合里实际挂在哪。

第一份材料定位了开发者工具的包名和官方 patch 行。这一份补上这些行在本仓现行组合里实际会发生什么。证据来自本仓锁定的 `vendor/dsh` `0.2.2-rc.5` 源码与 `packages/dsh-smart-assistant/cordis.patch.yml`，不改 `vendor/dsh`。

## 1. Developer tools：三行已经在 `--debug`，且不撞被禁用的设置页行

[`tools/dev/overlays/debug.overlay.yml`](../../../tools/dev/overlays/debug.overlay.yml) 已经插入 inspector（`captureFetch: true`）、session-inspector、client-ui-stats，并把 `ui-trajectory` 设回启用、打开 `cabinet-host.config.diagnosticsCommand`。[`tools/dev/start.sh:55`](../../../tools/dev/start.sh) 把 `pnpm start -- --debug` 映射成这份 overlay 的绝对路径 `--patch`。文件头仍写着旧用法 `pnpm start --fresh -- --patch …`，与脚本不一致。

三个客户端各挂各的槽，都不读被禁用的导出 / 插件清单：

| 包 | 运行时 inject | 挂在哪 |
|---|---|---|
| inspector 客户端 | 空数组（[`inspector/src/client/plugin.ts:44`](../../../vendor/dsh/packages/experimental/inspector/src/client/plugin.ts) ） | 宿主把 Chrome DevTools 挂在 `/inspector/devtools`（[`inspector/src/host/plugin.ts:18`](../../../vendor/dsh/packages/experimental/inspector/src/host/plugin.ts) ）。`captureFetch` 默认 `true`（[`bridge/controller.ts:141`](../../../vendor/dsh/packages/experimental/inspector/src/host/bridge/controller.ts) ）。 |
| session-inspector | `slots` `locale` `sessions` `uiSession` `uiConversation` `sidebarRightTabs`（[`session-inspector/src/client/index.ts:10`](../../../vendor/dsh/packages/experimental/session-inspector/src/client/index.ts) ） | 右侧栏 tab（[`views/index.ts:28`](../../../vendor/dsh/packages/experimental/session-inspector/src/client/views/index.ts) ）。不依赖 `session-log-download` 或 `ui-settings-session-log`。 |
| client-ui-stats | `slots` `sessions` `uiConversation` `locale`（[`client-ui-stats/src/client/index.ts:29`](../../../vendor/dsh/packages/experimental/client-ui-stats/src/client/index.ts) ） | `conversation.view` 槽，id `stats`，order 40（同文件 `:75-78`）。与 `ui-trajectory` 是并列视图，不是包含关系。 |

核心 patch 继续禁用 `ui-settings-plugin-inventory`（`:376`）、`ui-settings-session-log`（`:394`）、`session-log-download`（`:397`）。`--debug` 不会把它们打开。Session Inspector 不等于恢复 `/export`。

真身路径：`@deepseek-ai/dsh-experimental-client-ui-stats` 在 [`vendor/dsh/packages/experimental/client-ui-stats/`](../../../vendor/dsh/packages/experimental/client-ui-stats)，不在 `packages/client/ui-stats`。第一份材料 §1.2 那一行已改。

Node 24 下对这份 overlay 跑过 `--dump-config`，三个 inspector 行能被组合解析。短暂启动在 web 地址之前打印了 `dsh inspector: devtools://…`（[`inspector/src/host/plugin.ts:169`](../../../vendor/dsh/packages/experimental/inspector/src/host/plugin.ts) ），宿主 `apply` 已经执行。浏览器侧栏没有点开。这三个包不在 `vendor/dsh/node_modules`；当前 `pnpm dsh` 因为 vendor `lib/` 旧于 pin 而走源码，`tsx` 读 `tsconfig.tsx.json` 的 paths 才找得到它们。从已构建的 `lib/` 启动不会设这条映射。profile 的 `package.json` 只依赖 `dsh-smart-assistant`，实验包不进 profile 自己的 `node_modules`。

## 2. 和自研面各管一段，不替换

| 面 | 谁 |
|---|---|
| 浏览器 Toast / alert / console 黑匣子，`[dev:<port>]` | `@dsh-dev/tab-diag`，[`tools/dev/overlays/profile-patch-dev.yml`](../../../tools/dev/overlays/profile-patch-dev.yml) 经 `setup.sh` 进每次 dev 启动。Tier 0，不进 `--debug`。 |
| Cordis 树的可选查询 | [`tools/dev/dev-probe-core.ts:571-610`](../../../tools/dev/dev-probe-core.ts) 在 inspector 已挂载时，走 WebSocket `DSHInspector.getCordisTree`（`/inspector/devtools/cdp`）。自研探针消费原生面，不重做一份。 |
| 逐 turn / 逐 step 的上下文体积、TTFT、缓存 | 只有 `client-ui-stats`。 |
| TTFT / Decode / Tool 时间轨 | 原生 `ui-trajectory`。核心默认禁用，`--debug` 单独解禁。不是实验包。 |
| 柜台诊断命令 | `cabinet-host.config.diagnosticsCommand`，只在 `--debug` overlay。原生 inspector 不提供这条。 |
| 离线重建与产品旅程 CDP | [`probes/diagnose/`](../../../probes/diagnose)、[`probes/cdp/`](../../../probes/cdp)。它们查产品行为，不查 Cordis DevTools。 |

`@dsh-dev/tab-diag` 留在每次 dev 启动里。inspector 是可选的 `--debug` 档。把三行搬进 `profile-patch-dev.yml` 会让 `captureFetch` 默认抓请求，第一份材料的保守选择仍然成立。

## 3. 官方可选 bundle 不止开发者工具

设置页能切的可选清单在 [`vendor/dsh/packages/util/official-bundles/src/bundles.ts:56-73`](../../../vendor/dsh/packages/util/official-bundles/src/bundles.ts) 的 `OPTIONAL_BUNDLES`。本题只回答开发者工具（inspector-profile）。其余可选项不进核心 patch，也不进现有 dev overlay。人话对照在 [我们到底要干什么](261211-what-we-are-doing.md)。`@deepseek-ai/dsh-tool-session-query` 已经在 Gate 8 denylist 里，不因这次改判。退役的有 `dsh-experimental-schedule-bundle` 与 `dsh-experimental-agent-team-profile`（同文件 `:37-41`）。

## 4. 门禁实际扫到哪

[`checks/gates/composition.ts:73-82`](../../../checks/gates/composition.ts) 的 `FORBIDDEN_CORE_PACKAGES` 有 8 个名字，不含 inspector 三件套。循环只对 `patchText`（核心 `cordis.patch.yml`）做 `includes`（同文件 `:180-184`）。`headlessText` 会被解析（`:198-200`），但不进这个 denylist。

本仓 `cordis.patch.yml` 与 `headless.patch.yml` 目前都没有这三个包名。「发布不依赖」仍是结构事实，不是机械守卫。扫描面若要盖住无头面，得把 `headless.patch.yml` 算进去。这仍是落点，不是本次的改动。

## 5. 本次仍然没做的事

- 没有改 Gate 8，没有改核心 patch，没有建 issue / bug 卡。
- 没有改 `vendor/dsh`。
