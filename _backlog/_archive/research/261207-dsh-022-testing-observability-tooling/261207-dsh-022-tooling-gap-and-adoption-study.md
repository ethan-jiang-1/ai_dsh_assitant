---
topic: DSH 0.2.2 测试、探针、日志、侦测与端到端工具借鉴评估
intent: 站在项目 owner 视角，系统对照本仓现有质量/观测手段与钉住的 vendor/dsh（dsh-v0.2.2-rc.5）上游原生工具链，识别真实盲区、给出分级借鉴清单与明确不借鉴边界，供后续立卡决策使用（本阶段只做研究，不改代码）
---

# `vendor/dsh`（`dsh-v0.2.2-rc.5`）可借鉴的测试、探针、检测、日志与端到端手段研究

> **基线锚点**：本仓 `dsh-smart-assistant` V2（`0.3.0`，分支 `feat/upgrade-dsh-0.2.2`）｜上游子模块 `vendor/dsh` 钉住 `dsh-v0.2.2-rc.5`（`9c2670d3bce5275e0d1610272958121af87787bb`）。
> **研究边界**：只做只读源码核验与方案分析，不改动仓库源码、配置、测试或 `vendor/dsh`；所有上游包名、文件路径与符号均经实读 `vendor/dsh/` 验证。

---

## 一、先看清本仓性质与现有手段的真实水位

做“借什么、不借什么”的判断前，必须回到本仓作为 **DSH 插件分发包 + 有状态多席桌面幕僚应用** 的双重新鲜性质：

1. **包形态**：`packages/cabinet-core`（零 `@deepseek-ai/*` 依赖纯核）+ `packages/dsh-smart-assistant`（薄 DSH 适配层：`cabinet-host`、`cabinet-roster`、浏览器 classic-script 客户端、`cordis.patch.yml`、三档物理隔离预设 `cabinet-general` / `cabinet-external` / `cabinet-sealed`）。无自建 `bin`，一切运行寄生于宿主 `dsh` profile。
2. **高风险故障面**（从近期 `BUG-445..463` 的高频爆点反推）：
   - **客户端组合与交互面**：classic-script 客户端与原生 `dsh-web-app` 槽位/路由/主题/i18n 的接缝漂移、脏态渲染与迟绑定竞态；
   - **多席与专事协同面**：主理人 Lobby → Matter 专事 → 封密/外联席位跨会话派单、中断恢复、重连与磁盘持久化（`matters.json` / `dispatches.json` / `cabinet.yaml`）一致性；
   - **安全与权限边界面**：三档工具集物理隔离、Lite-IFC 污点阻断、SSRF 校验与代理路径、`engines.dsh` / Config Schema 兼容性；
   - **开发态排障效率**：`pnpm start` 拉起活实例后，启动失败、插件停在 `pending`、WebSocket 断连/补洞、以及多席运行异常的根因定位速度。

### 本仓现有手段全景盘点与真实盲区

| 维度 | 本仓现有手段（已较成熟） | 当前真实盲区（对应高发痛点） |
|---|---|---|
| **Plane 1 · 静态门禁与纯核单测** | 16 条 V2 门禁（`checks/gates/*.mjs`）、`tests/core/*.spec.ts`、`tests/composition/`（`Loader.unwrapExports` + 裸 ESM 产物校验） | 1) 客户端硬编码中英文文案缺编译/静态期 AST 拦截（靠运行态 regex + 人工走查，导致 `BUG-453..463` 反复暴露）；<br>2) 缺 `SlotMap` 目标键 AST 校验、`top-level await` 校验、裸 `undici` dispatcher（绕过代理）静态校验；<br>3) 未对自身 Schemastery `Config` 跑上游 `--dump-config-schema` 投影校验。 |
| **Plane 2 · Host/Client 零费真闭环** | Host 侧很强：`createRealCabinetHarness` 接真实 `AgentLoop` + `dsh-llm-replay`（`assertConsumed()`）+ `dsh-llm-mock-server`（3 条基础用例）+ 单轮五面金样 + 多轮三会话 `scenario-transcript.spec.ts` 不动点；<br>Client 侧：`SlotTestRuntime`（`slot-runtime-integration.spec.ts`）+ 手写 `createDshClientContractKit`（`dsh-client-contract-harness.ts`） | 1) **客户端 Rung 3 → Rung 4 存在断层**：当前仅用 `SlotTestRuntime` 单槽挂测 + `new Function(code)()` 模拟 `__ModuleLoader__`，尚未接入上游新提供的 **Whole-Client Tier（`TestClient` + `bundleRoster` + `RemoteMock`）** 在 jsdom 内真实跑通 `dsh-base + dsh-web-app + dsh-smart-assistant` 全量浏览器组装与客户端 `reload/unload` HMR；<br>2) `dsh-llm-mock-server` 只测了 `429` / `stream_disconnect` / `stall`，未利用其 20+ 种线级故障与 seeded `random` 混沌压测多席派单中断；<br>3) 多轮场景未复用 `dsh-session-snapshot` 的完整工作区终态 oracle（`captureExpectedWorkspaceSnapshot`）与刷新稳定化原语；<br>4) Vitest worker 异常崩退缺 PID/文件/信号归因。 |
| **Plane 3 · 浏览器 E2E 与几何探针** | `webui-preflight.mjs`（主题引导 + Remote 命名空间文本检查）、`webui-frozen-journeys.mjs`（J1–J11 无 Key 回放 + DOM/磁盘双验）、`webui-ux-walk.mjs --dirty-seed`（5 视口 × 8 项物理几何不变量） | 1) **静默警告漏检（高危假绿源）**：`probes/cdp/frozen-journeys-core.mjs:815` 只拦 `Runtime.consoleAPICalled` 的 `type === 'error'`，漏掉 `warning` 级别中上游重点盯防的 `connection lost` / `gap repair` / `discontinuous` / `web boot: warning`（可选插件未激活会静默绿灯！）；<br>2) 未测真实 WebSocket 断开重连保草稿、同端口宿主进程重启恢复、反向代理子路径前缀挂载（`/dsh/` 下 `api/cabinet.*` 与 Cookie `Path`）；<br>3) 无固定推进时钟（跨午夜相对时间风险）与结构化 ARIA 树金样；<br>4) `webui-preflight` 靠正则扫 combo bundle 文本，未读宿主实时 `pluginInventory/list` Fiber 状态。 |
| **Plane 4 · Opt-in 行为评测** | `checks/eval/`（8 簇 31 题 + `dsh-sdk-client` + `dsh-session-snapshot` `Rc/Rb/Mb` + Milestone/Minefield DAG + 1998 蜕变 + 校准 Judge） | 失败用例人工审阅（Error-Analysis-First）仍需手工翻 JSONL；可复用上游 `formatSessionMarkdown` 直接产出可读故障单。 |
| **运行态日志、探针与现场侦测** | `cabinet-host.log`（脱敏轮转）、`plugin:cabinet/*` 忽略型追踪记录、`/cabinet-diagnostics`、`@dsh-dev/tab-diag` 黑匣子（`dev-blackbox.jsonl` + `/api/dev-diag/snapshot`）、`pnpm diagnose --cabinet`（13 类异味 + 多根联邦拓扑）、`pnpm diagnose --live`（`lsof` 锁争用）、`debug.overlay.yml`（挂载了 `experimental-inspector` + `session-inspector`） | 1) **未采集 DSH 0.2.2 原生启动崩盘报告** `<DSH_HOME>/logs/startup-*.log`（`StartupError` 全量非枚举字段/原因链/未满足 `inject`）；<br>2) `debug.overlay.yml` 漏挂 `@deepseek-ai/dsh-experimental-client-ui-stats`（每轮/每步 TTFT、缓存命中、上下文增量、Compaction/Retry/Prune 行）；<br>3) 未利用 `ctx.inspector.publish()` 向 Chrome DevTools 统一时间线投喂 `cabinet/*` 结构化事件，也未在 `dev:probe` 中拉取 `ctx.inspector.cordis.getTree()` 或 `pluginInventory/list`；<br>4) 缺 `launchEnvironmentOf(ctx)` 变量来源层诊断（排障 `.env` / 代理 / `DEEPSEEK_BASE_URL` 覆盖问题）。 |

---

## 二、`vendor/dsh`（`0.2.2-rc.5`）可借鉴工具与手段全量深挖

按「测试底座 · 浏览器/E2E · 运行期探针与观测 · 日志/导出/启动诊断 · 静态检测门禁 · CI 可靠性工程」六大域拆解：

### 域 1：测试支持套件（`vendor/dsh/packages/test-support/`）

| 上游包 / 模块 | 0.2.2 关键能力与实证入口 | 本仓当前使用状态 | 对本仓的价值评估 |
|---|---|---|---|
| **`@deepseek-ai/dsh-client-test-runtime/src/assembly`**<br>（Whole-Client Tier） | `bundleRoster(bundles, anchor, disabledContext)` 直接解析 `dsh.bundle.patch` 组装真实 Web 浏览器插件清单；`createClientTest` / `TestClient.start` 在 jsdom 中经生产 `bootClient` 启动全套前端插件，默认 `allowInactiveEntries: false`（任一插件未激活即失败），内置 `reload(name)` / `unload(name)` 测客户端热重载与清理（`src/assembly/{bundle-roster,test-client,vitest}.ts`） | **未使用**（本仓仅在 `slot-runtime-integration.spec.ts` 用了包根的 `SlotTestRuntime` 单槽台，靠 `new Function(code)()` 模拟 `__ModuleLoader__`） | **极高（P1 核心补缺）**。直接把 `['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dsh-smart-assistant']` 放进 jsdom 跑真实全客户端组装、验证 `inject` 满足度、槽位冲突与 HMR 卸重装，毫秒级替代大量慢速 Chrome 排雷。 |
| **`@deepseek-ai/dsh-remote-mock`** | 端到端命名空间级 Typert Remote Mock：`mock.remote.<ns>.<method>` 复刻真实 Vitest spy，`mock.streams` 支持 `openStream` / `push` / `fail` / `opened(ep, n)` / `drained(ep)` 精确控制流帧与断流取消，teardown 自动执行 `assertNoUnmatched()` 抓漏配调用 | **仅轻度使用**（1 处单测） | **高（与 Whole-Client 配套）**。可系统替换 `dsh-client-contract-harness.ts` 中手写的 `remote` / `sessions` 假对象，减少「测试侧影子契约」漂移风险。 |
| **`@deepseek-ai/dsh-llm-mock-server`** | `startMockLlmServer` + `pnpm run mock:llm` 支持 20+ 种协议线级故障（`connection_reset`、`stream_disconnect`、`partial_disconnect`、`stall`、`empty_body`、`stream_eof`、`partial_eof`、`malformed_json`、`malformed_event`、`rate_limit`、`context_overflow`、`wrong_content_type`、`connection_refused`）及可复现种子的 `random` 权重混沌模式（`--seed`） | **仅浅用**（`real-loop-replay-and-chaos.spec.ts` 仅测 3 种基础故障） | **高（P1）**。本仓特有的「Lobby → Matter → 封密席位」长链路与异步派单非常怕 `partial_disconnect` / `malformed_event` / `context_overflow` 留下半截 `matters.json` 或卡死 `dispatches.json`，适合补一套固定 seed 的多席混沌回归矩阵。 |
| **`@deepseek-ai/dsh-session-snapshot`** | 除了本仓已用的 `normalizeSessionSnapshot` / `redactSessionSnapshotIds` / `captureWorkspaceSnapshot` / `sessionFixtureFiles` 外，0.2.2 提供了：`captureExpectedWorkspaceSnapshot`（完整 `workspace.expected/` 目录树独立 oracle，含 `.empty` 标记）、`stabilizeRefreshLog`、`reconcileCatalogCreationTimes`（校验父子会话创建时间一致）、`assertSessionFixtureVersion` / `writesCurrentSessionFixtures`、`snapshotSpillRoot`（稳定化大输出落盘路径） | **部分使用**（单轮金样 + 1 条多轮转录 + Eval `workspace-diff`） | **中-高（P2）**。可补强 `scenario-transcript.spec.ts`，把多轮场景从仅校验 JSONL 扩充到「JSONL 不动点 + 独立 `desk/shared` 终态目录树比对」，防止工具输出写歪文件却被文本断言放过。 |
| **`@deepseek-ai/dsh-tool-testkit`** | `defineContentToolFixture`、`executeToolFixture`、`executeModelToolFixture`（走真实 tool executor 与 JSON 序列化契约，拒绝不可序列化参数） | **未使用**（本仓自写了 `tests/host/helpers/execute-tool.ts`） | **中（P2）**。`execute-tool.ts` 仅 35 行、很轻；但在需要挂测试占位工具或直测 executor 行为的宿主测试里，可直接复用来避免手造假工具。 |
| **`@deepseek-ai/dsh-agent-loop-testkit`** | 新增 `provideWorkingDirectoryFixture(ctx)`、`createInboxStub()`、`unsupportedInbox()`、`unsupportedModel()`（显式 fail-fast 边界桩） | 已用 `mountAgentLoopTestDependencies` / `mountAgentLoopTestHarness` | **中（按需）**。写纯消费者隔离单测时，用 `unsupportedInbox()` / `unsupportedModel()` 比手写空桩更诚实（越界即抛错）。 |

---

### 域 2：浏览器 E2E、重连、HMR 与代理边界手段（`vendor/dsh/apps/web/tests/`）

> 注意：上游用 Playwright 驱动这些模式；**本仓不必照搬 Playwright 依赖**，核心是把以下 **高价值侦测模式** 移植到本仓已有的无依赖 CDP 驱动（`probes/cdp/`）与 Vitest 宿主/客户端套件中。

| 上游资产与源码位置 | 它抓什么真 Bug | 本仓对照现状 | 借鉴方式 |
|---|---|---|---|
| **`watchConsole` 静默告警绊线** + `acknowledgeReloadConnectionLoss`<br>（`apps/web/tests/scaffold.ts:1789-1812`） | 拦截 `/connection lost\|gap repair\|discontinuous\|web boot: warning/i`：`dsh web` 产品启动对可选插件失败只打 `web boot: warning` 不崩进程，但 E2E 中这属于必抓缺陷；WS 静默补洞（`gap repair`）也会掩盖真实掉线 | `probes/cdp/frozen-journeys-core.mjs:815` **仅监听 `type === 'error'`**，完全漏检 `warning`！ | **P0 必借**：在 `frozen-journeys-core.mjs` 与 `webui-ux-walk.mjs` 同时捕获 `warning` 并命中上述四类关键字直接 fail；仅在 J10 主动 `Page.reload()` 窗口豁免 `connection lost`，其余全部硬阻断。 |
| **反向代理子路径前缀夹具 `startPrefixProxy`**<br>（`apps/web/tests/prefix-proxy.ts`） | 零外部依赖 `node:http` + `node:net`（仅 138 行）：测试应用挂载在 `/dsh/` 等子路径下时，相对路径请求、`Set-Cookie` `Path=/` 重写与 WebSocket Upgrade 是否全部正常 | 本仓 `src/client/api.ts` 声明走文档相对路径 `api/cabinet.*`，但**从未实测非根前缀挂载**（任何一处误写硬编码 `/api/cabinet...` 都会在反代场景 404） | **P1 强推**：零重依赖，非常适合在 `probes/cdp/` 或 `tests/host/` 复用该思路做一条子路径前缀冒烟，一次性守死所有 `/api/cabinet.*` 路径拼接。 |
| **WebSocket 断连恢复测试模式**<br>（`apps/web/tests/connection-recovery.e2e.ts`） | 拦截 `/api/remote.mux`，连续 3 次以 `1012` 强制断开客户端/服务端双向 Socket，验证：① 无整页 `framenavigated`；② `[data-slot="root"]` 仍连接；③ 重连后收到新 `ready` 与 `session/follow` baseline；④ 未发送草稿不丢失 | 仅在 J10 测了 `Page.reload()`，**未测不刷页面的 WS 闪断重连**（Cabinet 面板轮询 + Matter 状态流 + 审批条在断连重连后极易出现状态撕裂或重复订阅） | **P1 强推**：在 CDP 层或 Whole-Client `RemoteMock`（`mock.streams.fail` + 重开）补一条 WS 闪断恢复回归。 |
| **宿主同端口重启恢复模式**<br>（`apps/web/tests/server-restart.e2e.ts`） | 真进程 `SIGTERM` 停服 → 同端口拉起新进程（含启动阻塞 IPC 同步点）→ 验证浏览器态与持久化会话无缝续接 | 未覆盖（本仓 `cabinet-roster` 维护席位根会话映射、`matters.json` 与 `rehydrate`，宿主重启是高发脏态场景） | **P1/P2**：结合本仓已有的 `matter-rehydrate.spec.ts`，在 CDP 旅程或子进程 E2E 中补一条「杀 Host → 同 home 重起 → 前端状态与磁盘一致」用例。 |
| **固定推进时钟 `pinBrowserClock` / `pinHostClock`**<br>（`apps/web/tests/scaffold.ts` + `apps/web/tests/README.md`） | 用共享 `WEB_FIXTURE_TIME` 锚定初始日期但按真实流逝时间推进（不破坏原生 `setTimeout`/定时器），避免跨午夜导致“今天/昨天”相对时间标签抖动 | `webui-frozen-journeys.mjs` 与 `walk:dirty` 种子时间写死在 `2026-11-29`，随系统时钟推进相对时间文案会漂移 | **P1**：在 `webui-frozen-journeys.mjs` / `walk:dirty` 注入 CDP `Emulation` / `Page.addScriptToEvaluateOnNewDocument` 固定推进时钟，彻底消除日期敏感抖动。 |
| **结构化 ARIA 树快照 `captureStableAria`**<br>（`apps/web/tests/scaffold.ts:1638-1668`） | 轮询直到区域 ARIA 快照连续两次稳定，再做路径/年龄 token 归一化并与 committed `.expected.md` 比对；比像素截图零平台字体抖动，比零散 CSS 选择器覆盖面广得多 | 本仓 CDP 旅程靠手写 DOM 选择器断言 + 物理几何 8 项不变量，缺页面语义/可访问性结构回归锁 | **P2**：CDP 原生支持 `Accessibility.getFullAXTree`，可在关键屏（Cabinet 主面板 / 侧栏席位树 / 审批条）择优评估轻量 AXTree 结构快照。 |
| **活态插件装卸 HMR 浏览器测试**<br>（`apps/web/tests/plugin-hmr-lifecycle.e2e.ts` & `client-plugin-live.e2e.ts`） | 离线 `isolatedPnpm`（`pnpm_config_offline=true`）+ 宿主机 `apply/dispose` 落盘 trace 文件验证启用/禁用/重装全链路；校验主题深浅色切换（`data-ds-dark-theme`）下侧栏 trailing icon 与 hover 状态不丢 | 本仓仅在 `tests/host/cabinet-host-hmr-safety.spec.ts` 测进程内 `fiber.dispose()`，未测真实 `pluginManager` 开关/重装 | **P2**：在发版级 smoke（`checks/release/`）或 Whole-Client `reload()` 中按需吸收。 |

---

### 域 3：运行期探针、可视化检查器与实时侦测（`packages/experimental/*` + `packages/host/*` + `packages/extensions/*`）

| 上游包 / 能力 | 核心机制 | 本仓现状 | 借鉴建议 |
|---|---|---|---|
| **`@deepseek-ai/dsh-host-plugin-inventory`**<br>（`pluginInventory/list` Remote） | 只读直读 `ctx.loader.entries()` 与 `ctx.get('agentPresets')?.compositionInventory()`：返回每个非 group 插件的 `id` / `module` / `enabled` / 真实根 Fiber `phase`（`pending` \| `loading` \| `active` \| `failed` \| `unloading` \| `null`）与启动报错诊断，以及**每个 Agent Preset 展开后的插件行与条件禁用求值结果** | **完全未使用**。`webui-preflight.mjs` 仅用正则扫描 combo JS 文本；`dev:probe` 看不到宿主实时 Fiber 状态和三档预设展开健康度 | **P0 强推**：<br>1) `pnpm dev:probe` / `pnpm diagnose --live` 直接调一次 `POST /api/pluginInventory/list`（复用本仓已有的 cookie 鉴权），瞬间列出所有 `pending`/`failed` 插件及三档预设 `cabinet-general` / `cabinet-external` / `cabinet-sealed` 真实挂载树；<br>2) `webui-preflight.mjs` 补上对 `cabinet-host` / `cabinet-roster` `phase === 'active'` 的强断言。 |
| **`@deepseek-ai/dsh-experimental-client-ui-stats`**<br>（以及统一开发包 **`@deepseek-ai/dsh-experimental-inspector-profile`**） | 在会话顶栏增加 **Statistics** 视图：按 Turn → Step 展开上下文 token、输出 token、Token 加权缓存命中率、TTFT、模型耗时 vs 工具耗时时间条、输出速率、`Context delta`（标红 Compaction 下降），勾选开关可展开 Compaction / Request Header / System Prompt / Tool-set 变更 / Retry / Approval / Prune 等全部非 step 事件行 | `tools/dev/overlays/debug.overlay.yml` 已挂 `experimental-inspector` 和 `session-inspector`，**漏挂了 `client-ui-stats`**！ | **P0 零成本立得**：只需在开发期 `debug.overlay.yml` 追加 3 行启用 `@deepseek-ai/dsh-experimental-client-ui-stats`（绝不进生产 `cordis.patch.yml`，严守 Gate 8），立刻获得极强 Prompt/缓存/工具耗时调优面板。 |
| **`@deepseek-ai/dsh-experimental-inspector` 编程观测 API** | 除了开浏览器 DevTools 外，0.2.2 暴露了双端同构服务 `ctx.inspector`：<br>1) `ctx.inspector.publish(topic, jsonPayload)`：非阻塞有界队列发布结构化观测事件到 Worker，自动报 sequence gap；<br>2) `await ctx.inspector.cordis.getTree()`（及 CDP `DSHInspector.getCordisTree`）：免开 Runtime/Debugger 直接读取 Host + 所有已连 Client 的语义化 `CordisTreeSnapshot`（含断开保留的 `disconnected` 客户端树）；<br>3) 内嵌底栏 DevTools（`Ctrl/Cmd+Shift+.`）+ Host `globalThis.fetch` 全量抓包（含流式 SSE 预览） | `debug.overlay.yml` 已加载该插件，但 `cabinet-host` / `cabinet-roster` 与 `dev:probe` **均未消费其编程 API** | **P2（按需深化）**：开发态下若 `ctx.get('inspector')` 存在，把 `recordCabinetTrace`（`ifc-gate` / `dispatch` / `matter`）同步 `publish` 一份到 DevTools 时间线；`dev:probe` 可选抓一份 `CordisTreeSnapshot` 诊断客户端/宿主 Fiber 泄漏。 |
| **`@deepseek-ai/dsh-client-ui-trajectory`（Host `ctx.sessionToolResults`）** | 0.2.2 增强了 Trajectory：Host 侧内存保留每个 live 会话最近 1000 条工具调用的**策略执行后原始结构化返回值**（`toolResults.watch`），支持在界面点选任意工具查看原始 JSON 返回、PTC 子调用树与耗时甘特图 | `debug.overlay.yml` 已确保 `ui-trajectory` 开启 | 已有，配合 `client-ui-stats` + `session-inspector` 形成完整开发观测三件套。 |
| **`@deepseek-ai/dsh-tool-cordis`** | 给开发期 Agent 提供 `cordis_inspect_list` / `cordis_inspect_query` 只读自省工具（查 Service/Event 目录、实时 Loader 配置与 JSON Schema 投影） | 未使用 | **P2 仅作参考**：绝不进生产幕僚预设；仅在将来如果做「用 DSH 自身开发本插件」的 dev overlay 时有参考价值。 |

---

### 域 4：日志、启动故障转储、导出与环境溯源（`apps/cli/src/` + `packages/session*` + `packages/util/*`）

| 上游机制 / 包 | 0.2.2 具体实现 | 本仓现状 | 借鉴建议 |
|---|---|---|---|
| **CLI 原生启动诊断转储 `startup-*.log`**<br>（`apps/cli/src/startup-diagnostics.ts` + `dsh-app-boot` `StartupError`） | `dsh` 启动失败时，不仅打印摘要到 stderr，还会以 `0600` 权限在 `<DSH_HOME>/logs/startup-<iso>-<uuid>.log` 落盘完整 `util.inspect(..., { depth: null, showHidden: true, customInspect: false, getters: false })` 报告——含 `configurationPath`、所有 `failed`/`pending` 插件及缺失 `missing` 服务、`AggregateError` 与嵌套 `cause`、以及启动期全部 loader `warn/error` 日志 | **`dev-probe-core.mjs` 与 `diagnose-core.mjs` 均未读取 `startup-*.log`**！启动失败时维护者往往要手工翻终端或临时日志 | **P0 必借**：让 `dev-probe-core.mjs`（`pnpm diagnose --live` / `pnpm dev:probe`）与 `pnpm start` 失败路径自动扫描并脱敏展示 `<DSH_HOME>/logs/startup-*.log` 最新 1–3 份报告，一键定位启动死因。 |
| **`dsh --dump-config-schema` / `generateConfigSchema`**<br>（`@deepseek-ai/dsh-app-boot` + `apps/cli/tests/dump-config-schema.expected.e2e.ts`） | 不执行插件 `apply()`，把组合后的每个插件 Schemastery `Config` 投影为标准 JSON Schema 2020-12，并在 `x-cordis` 中报告不支持的约束、未知 Config 或递归默认值诊断 | 本仓只用 `--dump-config`，**从未跑过 `--dump-config-schema`** | **P0 强推**：在 `tests/composition/` 或 `checks/release/` 增加一条无副作用检查，确认 `cabinet-host` / `cabinet-roster` 的 Schemastery `Config` 投影零 `x-cordis` 错误，保证与上游 Settings / `config-editor` 持续兼容。 |
| **`@deepseek-ai/dsh-session-log-export`**<br>（纯函数 `formatSessionMarkdown(events, sourcePath?)` + `/export` ZIP） | 1) 纯后端无 IO 工具 `formatSessionMarkdown` 直接把事件数组转为带 `<details>` 折叠工具过程、跳过系统/注入噪声、保留代码块边界的干净 Markdown；<br>2) `/export` 路由把会话 + 所有子会话 + 附件打包为流式 ZIP（缺件写入 `attachments-missing.txt`） | `pnpm diagnose` 只出摘要 JSON/文本，人工复盘 Eval 错题或贴 `BUG-NNN` 证据时缺乏可读转录导出 | **P2 推荐**：在 `probes/diagnose/` 与 `checks/eval/` 的导出工具中直接复用 `formatSessionMarkdown` 生成单席可读转录；用户侧在 Web 中也已原生获得 `/export` 能力。 |
| **`@deepseek-ai/dsh-launch-environment`**<br>（`launchEnvironmentOf(ctx)`） | 冻结并记录每个环境变量的真实来源层：`inherited process env` > `<cwd>/.env` > `$DSH_HOME/.env`，并提供 `getFrom(name, sources)` 排除不可信层 | 本仓 `/cabinet-diagnostics` 与 `dev:probe` 仅读扁平 `process.env`，遇到凭据/代理/endpoint 异常时难以一眼分辨是谁覆盖了谁 | **P2 推荐**：在 `/cabinet-diagnostics` 或宿主诊断输出中附带关键变量（`DEEPSEEK_BASE_URL`、`HTTP_PROXY`、`HTTPS_PROXY`、`NO_PROXY`）的来源层标注（只打印来源层名称，绝不打印密钥值）。 |
| **`@deepseek-ai/dsh-workspace-changes`** | 每轮基于临时 git index/object dir（不碰用户 `.git`）+ 文件工具前/后整文件拷贝生成 `workspace/changes` 事件与逐文件 diff | 本仓 `checks/eval/lib/workspace-diff.mjs` 用整目录扫描算 `Rc/Rb/Mb`，桌面工作台本身没有改文件摘要 | **P2 观察**：Eval 的整目录扫描对 `Mb == 0` 更严格（覆盖任意外部/shell 改动），无需替换；但在产品/调试侧了解上游已原生支持 `workspace/changes` 事件，避免将来重复造轮子。 |
| **`@deepseek-ai/dsh-session-telemetry`（`sessionTelemetry/record` 瀑布流设计）** | 仅借鉴其 **fail-closed 脱敏瀑布流契约**（监听器抛出即拦截该条记录、外发脱敏不改写原始规范日志） | 本仓 `cabinet-host.log` 与 `dev-blackbox.jsonl` 各自独立写正则脱敏 | **仅借设计模式，不接入 OTel 后端**（见第四节）。 |

---

### 域 5：静态检测与 AST 门禁思想（`vendor/dsh/scripts/`）

> 本仓门禁坚持「16 条精兵不膨胀」（`docs/policy.md`），因此**不建议照搬上游几十个独立脚本**，而是挑选 4 个真正能堵住本仓高发缺陷的 **TS AST 级规则**，按需并入现有对应门禁文件：

| 上游脚本 | 它如何做（AST 级，非脆弱正则） | 本仓能堵什么真洞 | 建议归属（不新增门禁号） |
|---|---|---|---|
| **`scripts/verify-client-ui-i18n.ts`** | 用 TypeScript AST 遍历所有前端源码，跳过 `locale.ts`/`locales/`，拦截 JSX 文本节点与 14 类文案属性（`aria-label`/`title`/`placeholder`/...及 `*Label/*Title/*Tooltip` 后缀）中的硬编码自然语言字面量 | 直接根治本仓最近 `BUG-453..463` 频繁出现的「前端漏翻译/双语混排/英文纯净度回归」，把发现时机从 Chrome `walk:dirty` 提前到毫秒级 `pnpm verify` | 并入现有客户端守卫（`checks/gates/architecture-boundary.mjs` 或扩展 `ux-invariants-contracts.spec.ts`） |
| **`scripts/verify-no-bare-dispatcher.ts`** | 用 TS AST 追踪 `undici`（含重命名导入与动态 `await import('undici')`）的 `Agent`/`ProxyAgent` 构造及 `fetch(..., { dispatcher })`，要求必须走 `@deepseek-ai/dsh-http-proxy` 的 `proxyRouteFor(url)` 或显式标注 `proxy-exempt:` 原因 | 本仓有 Layer 2 SSRF 防护与外联 `web_fetch`，极易在修复 DNS pinning 时无意绕过用户代理（上游正是在 `web-fetch-http` 踩过同款大坑！） | 并入 `checks/gates/safety-isolation.mjs` 或 `architecture-boundary.mjs` |
| **`scripts/verify-no-top-level-await.ts`** | 用 TS AST 检测可导入包源码中模块顶层的 `await` / `for await` / `await using`（忽略字符串/注释） | 防止发布包（尤其是 `cabinet-core` 与 `dsh-smart-assistant`）引入异步模块求值，避免阻塞 Cordis 同步加载或未来兼容浏览器 Worker 打包 | 并入 `checks/gates/self-containment.mjs` |
| **`scripts/slot-walk.ts`** + **`scripts/verify-cordis-config.ts`** | 1) `slot-walk.ts` 用 TS AST 提取 `declare module '@deepseek-ai/dsh-client-ui-slots'` 的全量 `SlotMap` 声明及所有 `slots.register` 调用；<br>2) `verify-cordis-config.ts` 校验 `!!js` 只能出现在 `config` / `disabled`，禁止误填进 `id`/`name`/`inject` 等静态字段，并校验 preset 平面隔离 | 1) 每次升 `vendor/dsh` pin 时，机械核验本仓客户端 `slots.register(...)` 的每一个目标槽位键仍在 `vendor/dsh` 的真实 `SlotMap` 中，不再靠 Chrome 跑崩才发现槽位改名；<br>2) 加强对 `cordis.patch.yml` 与 `headless.patch.yml` 的 `!!js` 误用防护 | 并入 `checks/gates/composition.mjs` |

---

### 域 6：CI 测试可靠性、崩退诊断与跨平台底座（`scripts/` + `.agents/skills/`）

| 上游资产 | 核心价值 | 适用场景 |
|---|---|---|
| **`scripts/coverage-fork-diagnostics.ts`**（`DiagnosticForkWorker` 继承 Vitest `ForksPoolWorker`） | 当 Vitest worker 非预期崩溃（OOM / `SIGKILL` / `SIGTERM` / IPC 断连）时，结构化输出 `pid`、`workerId`、正在执行的精确 `files` 列表、`exitCode`、`signalCode`，不再只看到模糊的 `Worker exited unexpectedly` | **P2**：可零侵入接入 `vitest.config.ts` / `checks/test/run.mjs`，大幅缩短 CI 偶发 worker 崩退排查时间 |
| **`scripts/test-fixture-cleanup.ts`**（`unlinkFixtureLinks` + `removeFixtureSafely`） | 先递归 `lstat` 摘除 symlink/junction 再带 `maxRetries: 50, retryDelay: 200` 做 `rmSync`，防止 Windows `rmSync` 顺着 junction 删穿仓库本体以及杀子进程后异步释放句柄引发的 `EPERM` | **P2**：如果后续提升 Windows CI/安装兼容性，`checks/release/` 与 `tests/host/` 临时目录清理可直接套用 |
| **`.agents/skills/dsh-ci-test-reliability/SKILL.md`** | 上游沉淀的并发拓扑与反 flaky 铁律：原子 `listen(0)` 禁先探后绑、显式状态屏障禁 `sleep`、`afterEach` 必须等子进程/服务器 **quiescence**（而非仅调用 `kill()`/`close()`）、以及独立 `ci-flake-diagnosis.md` 排障法 | **P1/P2（低成本知识吸收）**：可直接对齐到本仓 `tests/` 与 `probes/cdp/` 审查清单（例如检查 `probes/cdp/` 中是否仍有固定 `delay(...)` 可替换为明确状态等待） |

---

## 三、上游演化带来的一条隐藏兼容性预警（必须关注）

实读 `vendor/dsh/scripts/verify-plugin-record-callers.ts` 发现一个值得 owner 记在心上的上游动向：

- 上游在自身仓库中用 AST 门禁明确约束：**仅允许 `packages/experimental/*` 在生产代码调用 `appendPluginRecord`（写入 `plugin:*` 忽略型记录）**，并注释说明 *Session 格式迁移仅对 `plugin:` 记录做 best-effort 保留*，正式官方包需声明独立事件类型。
- 本仓 `packages/dsh-smart-assistant` 作为外部第三方插件，当前通过 `recordCabinetTrace`（封装 `appendPluginRecord`）写入 `plugin:cabinet/ifc-gate`、`plugin:cabinet/dispatch`、`plugin:cabinet/effort-override` 等关键诊断追踪（见 `tests/host/observability.spec.ts` 与 `probes/diagnose/diagnose-core.mjs`）。
- **结论**：外部插件使用 `appendPluginRecord` 仍是当前 0.2.2 唯一合法的插件自写会话追踪通道（无需更换），但**后续每次升级 `vendor/dsh` 格式版本（如未来 V4 → V5）时，必须把 `plugin:cabinet/*` 在迁移管线中的保留性与 `diagnose-core.mjs` 的读取兼容性列为必查回归项**。

---

## 四、分级借鉴路线图（决策备选，暂不实施）

按 **「投入产出比 × 堵住真实高发缺陷的能力」** 分为三档：

### P0 · 极低成本立得（建议下一轮优先收口）

1. **升级 CDP 控制台绊线（借 `scaffold.ts` `watchConsole`）**
   - **改动面**：`probes/cdp/frozen-journeys-core.mjs`、`probes/cdp/webui-ux-walk.mjs` + 对应负例测试。
   - **收益**：彻底堵住「只报 `console.error` 放过 `web boot: warning`（插件未激活）与 `gap repair` / `discontinuous`（WS 静默补洞）」的假绿漏洞。
2. **接入 `startup-*.log` + `pluginInventory/list` 到活态侦测与预检**
   - **改动面**：`tools/dev/dev-probe-core.mjs`、`probes/cdp/webui-preflight.mjs`。
   - **收益**：`pnpm diagnose --live` / `pnpm dev:probe` 一键还原启动崩盘原因与实时 Cordis Fiber / 三档预设挂载树；预检从“猜 bundle 文本”升级为“读宿主真实 Fiber `active` 状态”。
3. **`debug.overlay.yml` 补挂 `@deepseek-ai/dsh-experimental-client-ui-stats`**
   - **改动面**：`tools/dev/overlays/debug.overlay.yml`（仅 3 行，纯开发态，不碰生产包）。
   - **收益**：开发调试立即可见按轮/按步的 TTFT、缓存命中率、上下文增量、Compaction/Retry/Prune 明细。
4. **增加 `--dump-config-schema`（`generateConfigSchema`）无副作用 Schema 投影验证**
   - **改动面**：`tests/composition/` 新增 1 条用例。
   - **收益**：确保 `cabinet-host` / `cabinet-roster` 的 Schemastery `Config` 始终可被 DSH 0.2.2+ 设置页与 `config-editor` 无警告投影消费。

### P1 · 高杠杆架构补强（按切片排期）

5. **客户端测试接入 Whole-Client Tier（`dsh-client-test-runtime/src/assembly` + `dsh-remote-mock`）**
   - **收益**：补齐客户端 Rung 3 → Rung 4 断层——在 jsdom 毫秒级跑通真实 `web` profile + `dsh-smart-assistant` 组合激活（`allowInactiveEntries: false`）、客户端 `reload/unload` HMR、以及 `RemoteMock.assertNoUnmatched()`，把大量 UI 接缝缺陷从慢速 Chrome 左移到 `pnpm test:spec`。
6. **扩充 `dsh-llm-mock-server` 多席混沌矩阵**
   - **收益**：覆盖 `partial_disconnect` / `partial_eof` / `malformed_event` / `context_overflow` + 固定 seed `random` 模式下的 Lobby→Matter→Sealed 派单原子性与磁盘零残留。
7. **补齐浏览器真实运维边界（WebSocket 闪断重连 + 反向代理子路径 `prefix-proxy` + 固定推进时钟）**
   - **收益**：证明 Cabinet 面板、专事卡、审批条与 `/api/cabinet.*` 在 WS 抖动、`/dsh/` 前缀反代和跨午夜场景下均不撕裂。
8. **精选 3–4 条 TS AST 静态守卫并入现有门禁（`client-ui-i18n`、`no-bare-dispatcher`、`no-top-level-await`、`slot-walk` 槽位核验）**
   - **收益**：用静态确定性取代重复人工巡检（特别是前端双语文案与 DSH 升版后的 `SlotMap` 断链）。

### P2 · 按需提效项（遇到对应痛点再取用）

9. **`ctx.inspector.publish` 可选挂载 + `cordis.getTree()` 抓取**：开发态在 Chrome DevTools 统一时间线联动 `cabinet/*` 事件与 Cordis 树。
10. **复用 `dsh-session-log-export` 的 `formatSessionMarkdown`**：增强 `pnpm diagnose` 与 `checks/eval/` 错题可读导出。
11. **复用 `dsh-session-snapshot` 的 `captureExpectedWorkspaceSnapshot` / `stabilizeRefreshLog` / `reconcileCatalogCreationTimes`**：强化多轮场景的独立磁盘树 oracle；按需评估 `dsh-tool-testkit`。
12. **测试稳定性底座**：`DiagnosticForkWorker`（Vitest worker 崩退归因）、`removeFixtureSafely`（Windows junction 安全清理）、`launchEnvironmentOf(ctx)`（诊断环境变量来源层）。

---

## 五、明确「不借鉴 / 保持拒绝」清单（守住本仓宪法边界）

同样重要的是说清**为什么不把 `vendor/dsh` 的全部测试基建都搬进来**（对照 [`docs/testing.md`](../../../docs/testing.md) §八与 [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)）：

| 上游手段 | 结论 | 拒绝理由 |
|---|---|---|
| **per-file 100% 行覆盖率硬门禁**（`pnpm run test:coverage`） | **不借** | 已明确否决（行覆盖率 KPI 倒逼刷水测、绑死私有实现）；仅 `packages/cabinet-core/src` 局部死代码探测保留在重启条件 #1。 |
| **e2e 车道 `retry: 2`** | **不借** | 本仓全层禁 retry，反假绿；非确定性靠 `repeat >= 3` 并列报 `pass@k` / `pass^k`，不靠重试掩盖竞态。 |
| **`@deepseek-ai/dsh-loader-smoke`** | **不借** | 面向带独立 `bin` 的 example；本仓无 `bin`，子进程产物面由 `release-smoke` 与 `cdp:journeys` 完整覆盖。 |
| **全套 `benchmarks/`（含 cgroup `test:bench:memory`）与 `vitest.web-stress.config.ts`** | **不借** | 属于平台级热路径/长会话内存压测基建，本仓插件无此类 SLA，引入会显著增加维护负担。 |
| **Playwright 整体替换 `probes/cdp/cdp-driver.mjs`** | **暂不借** | 本仓零重包依赖原则（硬规则 8）+ 轻量化 `pnpm start` 首屏预检依赖直连本机 Chrome CDP；上游 `apps/web/tests/` 的核心价值在于**测试模式**（`watchConsole` / `prefix-proxy` / WS 断开 / 固定推进时钟），这些模式均可直接在现有 CDP + Whole-Client jsdom 体系落地，无需强绑 Playwright 二进制下载链。 |
| **`@deepseek-ai/dsh-otel` / `dsh-session-telemetry-otel` / `dsh-host-product-telemetry-otel`** | **不借** | 本仓定位为本地隐私优先的桌面幕僚团（含 `cabinet-sealed` 物理封密档），不应引入外发遥测栈；仅借鉴 `sessionTelemetry/record` 的 fail-closed 脱敏瀑布流思路。 |
| **将 `experimental-inspector` / `client-ui-stats` / `tool-cordis` 写入生产 `cordis.patch.yml`** | **严禁** | 违反 Gate 8（核心包零非闭包实验包）且 `experimental-inspector` 允许本地任意代码执行与未脱敏 fetch 抓包；严格限定在 `tools/dev/overlays/debug.overlay.yml` 开发态按需挂载。 |

---

## 六、供决策的收口问题

本调研停留在 `_backlog/research/`，不做任何源码/配置改动。若 owner 认可上述方向，后续可按以下自然切片拆卡（待拍板后再建 issue）：

1. **切片 A（P0 可观测与假绿兜底，改动极小）**：`watchConsole` 告警绊线 + `startup-*.log` 纳入 `dev:probe` + `pluginInventory/list` 纳入 `dev:probe`/`preflight` + `debug.overlay.yml` 加 `client-ui-stats` + `--dump-config-schema` 测试；
2. **切片 B（P1 客户端与网络韧性升级）**：接入 Whole-Client Tier（`bundleRoster` + `TestClient` + `RemoteMock`）+ `prefix-proxy` 反代路径验证 + WS 闪断恢复 + `dsh-llm-mock-server` 多席混沌矩阵；
3. **切片 C（P1 静态 AST 防呆增强）**：把 `client-ui-i18n`、`no-bare-dispatcher`、`no-top-level-await` 与 `SlotMap` 核验按需并入现有 V2 门禁。
