---
topic: DSH 0.2.2 测试、探针、端到端与日志侦测二轮补漏研究（一轮后逃逸复盘 + 高杠杆增量借鉴）
intent: 站在项目 owner 视角，在一轮 QA 升级（684e279 + eaa4b0e）基础上，对照全历史逃逸账本（尤其一轮后新逃出的 BUG-464..488）与现役工具链源码审计实锤的半落地/死代码盲洞，从 vendor/dsh（dsh-v0.2.2-rc.5）精选最顺手、最高杠杆、零重依赖的 5 件二轮补漏武器，并明确目录落点与不借鉴边界（本阶段只做研究，零代码改动）
---

# DSH 0.2.2 测试、探针、端到端与日志侦测二轮补漏研究

> **基线锚点**：`dsh-smart-assistant` V2（`0.3.0`，分支 `feat/upgrade-dsh-0.2.2`，`HEAD = 1522a07`）｜钉住上游 `vendor/dsh`：`dsh-v0.2.2-rc.5`（`9c2670d3bce5275e0d1610272958121af87787bb`）。
> **研究边界**：本调研严格停留在 `_backlog/research/`，**未改动**任何源码、测试、探针、工具、门禁、文档或 `vendor/dsh/`。文中提及的所有文件路径、行号、包名与符号均经实读源码与 git 历史核验。

---

## 一、一轮已落盘资产边界（不重复造已有的轮子）

在讨论「二轮还能借什么」之前，先把一轮研究（[归档研究题](../261207-dsh-022-testing-observability-tooling/README.md)）及两个落地提交（`684e279` 与 `eaa4b0e`）**已经收走并运行**的能力划清：

- **客户端产物组装与槽位**：[tests/client/assembled-web-boot.spec.ts](../../../../tests/client/assembled-web-boot.spec.ts)（含 [assembled-web-boot.ts](../../../../tests/client/helpers/assembled-web-boot.ts)）已能把 `lib/client/index.js` 与 `vendor/dsh` 客户端构建产物放进 `AppWebEntry` + `RemoteMock` 跑起极简启动验证；[slot-runtime-integration.spec.ts](../../../../tests/client/slot-runtime-integration.spec.ts) 已覆盖 `SlotTestRuntime` 挂卸。
- **CDP 探索与几何不变量**：[probes/cdp/webui-frozen-journeys.mjs](../../../../probes/cdp/webui-frozen-journeys.mjs)（J1–J11，含 `watchConsole` 四模式降级绊线与固定推进时钟）、[probes/cdp/webui-ux-walk.mjs](../../../../probes/cdp/webui-ux-walk.mjs)（`walk:dirty` 五桌面视口 + `390×844` 移动端）、[probes/cdp/geometry-invariants.mjs](../../../../probes/cdp/geometry-invariants.mjs)（`ringCutBy` 焦点环裁切与闭合 `<details>` 排除）、[probes/cdp/explore-kit.mjs](../../../../probes/cdp/explore-kit.mjs)（交互探索辅助）。
- **活态 / 离线排障与宿主混沌**：[probes/cdp/webui-preflight.mjs](../../../../probes/cdp/webui-preflight.mjs) 接入 `/api/pluginInventory/list`；[tools/dev/dev-tab-diag/index.js](../../../../tools/dev/dev-tab-diag/index.js) 回放 `ctx.logger.buffer`；[tools/dev/dev-probe-core.mjs](../../../../tools/dev/dev-probe-core.mjs) 读取 `startup-*.log` 与 `/api/pluginInventory/list`；[tools/dev/overlays/debug.overlay.yml](../../../../tools/dev/overlays/debug.overlay.yml) 已配 `experimental-inspector` / `session-inspector` / `client-ui-stats`；[tests/host/real-loop-replay-and-chaos.spec.ts](../../../../tests/host/real-loop-replay-and-chaos.spec.ts) 接入 `dsh-llm-mock-server` 混沌与 `dsh-base` 3 护栏；[tests/host/scenario-transcript.spec.ts](../../../../tests/host/scenario-transcript.spec.ts) 接入 `UNKNOWN_TOOL` 反投毒；[tests/composition/v2-bundle.spec.ts](../../../../tests/composition/v2-bundle.spec.ts) 接入 `createConfigProjector`（`--dump-config-schema`）；[checks/gates/composition.mjs](../../../../checks/gates/composition.mjs) 与 [checks/gates/architecture-boundary.mjs](../../../../checks/gates/architecture-boundary.mjs) 接入 `SlotMap` 与相对路径 `api/*` AST 守卫。

**核心问题**：既然一轮 4 件套已经全线绿灯落地，为什么紧随其后的二、三轮实机探索还是又抓出了 **25 个真实缺陷（`BUG-464..488`，含 P0 物理隔离击穿 `BUG-477`）**？同时，一轮落地后的工具链内部是否还藏着「名义上接了、实际上没真跑通或有假绿裂缝」的地方？

---

## 二、两面验尸：一轮后真实逃逸（`BUG-464..488`）+ 现役工具链半落地/盲洞实锤

### 2.1 跨 `0.2.1 → 0.2.2` 全历史端到端逃逸账本（377 张已修卡 + 一轮后 25 新卡）

汇总全仓历史已修卡与 `feat/upgrade-dsh-0.2.2` 升级以来的三轮真机发现，真正穿透单元测试、只能靠端到端或实机审计抓出来的缺陷，**一轮后非但没有收干，反而在四个面持续冒烟**：

| 逃逸簇 | `0.2.1` 历史代表 | `0.2.2` 一轮前（`BUG-445..463`） | **`0.2.2` 一轮落地后仍逃逸（`BUG-464..488`）** | 为什么现有 4 件套没拦住？ |
|---|---|---|---|---|
| **簇 A · DSH 原生能力暗增引发的隔离击穿 & 壳层接缝漂移** | `BUG-126..131`（专席首屏/CSS/effort）、`BUG-209..241`（快捷键/菜单/双语）、`BUG-395..408` | `BUG-447`（`/permission`）、`BUG-453..460`（`[inert]` 抽屉、`developer-tools`、8 语言、分支按钮、遥测弹窗、Header 右键） | **`BUG-477`（P0：`@session` `sessionReferenceResolver` 绕过 `cabinet-external` 物理隔离泄漏内密财务会话）**<br>**`BUG-465`**（0.2.2 新增 `Alt+⌘P` 文件搜索绕过临时对话隔离）<br>**`BUG-464`**（`ui-schedule` 筛选按钮被误劫持）<br>**`BUG-484`**（`/routine` 越界进隔离席 + 中英混杂）<br>**`BUG-487`**（0.2.2 `window-drag-regions` 缺 `data-window-drag-exclude` + 死令牌 `--dsw-bg-elevated`） | `assembled-web-boot.spec.ts` 只有 **2 个用例（87 行）**，只测了首屏挂载 + `zh-CN` 设置弹窗，**从未巡检活注册表（`slots`/`shortcuts`/`contextMenus`/`inputTriggers`）与 8 语言**；`cabinet-composition.spec.ts` 手写 16 行旧 `HOST_PLANE` 白名单，**没有用真实 `dsh-base`/`dsh-web-app` bundle patch 做闭集服务盘点**，上游新加 `sessionReferenceResolver` 或快捷键 `KeyP` 时测试全绿放行。 |
| **簇 B · 真实异步交互、HTTP 并发竞争与服务端/前端契约脱节** | `BUG-159..160`（RMW 并发）、`BUG-410/411`（刷新丢失/未访问竞态）、`BUG-414`（日程谎报）、`BUG-416`（覆盖损毁）、`BUG-420`（轮询回弹） | `BUG-445`（paused 日程孤儿）、`BUG-450..452`（idle 专事、交付目录抢占、脏 `pendingItems`） | **`BUG-479`**（双击保存触发并发 `HTTP 409 Conflict`）<br>**`BUG-480/482`**（前端漏校验透传后端爆英文 `HTTP 400`）<br>**`BUG-466`**（专事/手动定时在三处隐身 + UTC 裸露，宿主 `schedule.list` 契约失配）<br>**`BUG-468`**（切外联档目录密级状态与 DOM 脱节）<br>**`BUG-488`**（读记忆失败静默吞错伪装为空） | **三大脱节**：① `frozen-journeys-core.mjs` 独立手搓 CDP 驱动，**完全没有 `Network.enable` 与 `HTTP >= 400` 失败断言**（并发 409 / 表单 400 全放过）；② `cabinet-routes.spec.ts` / `route-invariants-matrix.spec.ts` 手搓 mock 了 4 个 DSH 服务，**mock 形状已与 0.2.2 真实接口漂移**，且零并发 HTTP RMW 测试；③ 宿主默认 `baseGuards: false`、`compression: 'none'`。 |
| **簇 C · 真实浏览器多态（语言/暗色/窄屏输入/焦点环/子路径反代）** | `BUG-298`、`BUG-407` | `BUG-454/455`（6 国语言泄漏）、`BUG-457/458`（720×450 裁切、英文 Tab 截断） | **`BUG-485/486`**（英文阅读器核验失败原因漏中文、中文表单露英文枚举 `confidential`/`low`）<br>**`BUG-471`**（看板/Tab 焦点环裁切）<br>**`BUG-476/483`**（`390×844` 移动端快速记住/资料库/新建规则输入框被压至 128–175px）<br>**`BUG-467`**（专席直连隐藏原生 effort 标签） | `webui-ux-walk.mjs` **写死 `allowCjk: true`**，零实机 `en-US` 走查、零 `dark` 主题走查；`geometry-invariants.mjs` 曾漏扫常规页内输入框且未排除闭合 `<details>`；`prefix-proxy.mjs` **写进了仓库却从未接进任何真实浏览器探测脚本**。 |
| **簇 D · 多面板死胡同、表单状态与空态/确认流闭环** | `BUG-169`（不可信冲突）、`BUG-412/413`、`BUG-421` | `BUG-461/462/463`（新建跳临时对话、空例程死点、临时对话引导矛盾） | **`BUG-469..475`**（空表单报错指向隐藏 ID、手动记忆无「别记」、`---` 分隔线变死按钮、三处外源冲突死胡同、删除例程无确认、搜索空态纯白）<br>**`BUG-478/481`**（待批准进修提案在记忆中心隐身 + `AmbientDock` 死路、改口径裸输入框无按钮） | `tests/client/` 与 `cdp:journeys` **偏重单页静态渲染与“顺风路径”**，缺少「隔离脏态（`--dirty-seed`）下跨面板状态一致性（角标数字 == 目标页可见条目数） + 双向操作可达性（增→改→删→刷新重读）」的闭环验证，且部分 `ux-invariants-contracts.spec.ts` 用裸假 `ClientContext` 绕过真组件。 |

### 2.2 源码审计实锤：现役工具链里 6 处「半落地 / 漂移 / 假绿 / 死代码」盲洞

在决定向 `vendor/dsh` 借什么之前，必须先看清我们自己手里已经有的工具到底哪里「没接通」：

1. **`probes/cdp/prefix-proxy.mjs` 是“抽屉里的武器”——真实浏览器探针从未接通它**：
   - [probes/cdp/README.md](../../../../probes/cdp/README.md) 宣称 `cdp:journeys` 验证了 `/dsh/` 子路径反向代理，但全仓 `git grep` 显示 `startPrefixProxy` **只在单测 [tests/checks/frozen-journeys-core.test.mjs](../../../../tests/checks/frozen-journeys-core.test.mjs) 被导入**，[webui-frozen-journeys.mjs](../../../../probes/cdp/webui-frozen-journeys.mjs) 与 [webui-ux-walk.mjs](../../../../probes/cdp/webui-ux-walk.mjs) 从未启用它；更危险的是，这两个探针脚本自身在 `evaluate()` 里硬编码了根绝对路径 `fetch('/api/cabinet.state')`，一旦真过 `/dsh/` 反代就会当场暴露。
2. **三套并立的原生 CDP 驱动，最核心的 `cdp:journeys` 反而最缺防线**：
   - [cdp-driver.mjs](../../../../probes/cdp/cdp-driver.mjs)（`walk:dirty` 用）具备 `Network.enable` / `failedRequests` / `setNetworkOffline()`；而 [frozen-journeys-core.mjs](../../../../probes/cdp/frozen-journeys-core.mjs)（`cdp:journeys` 用）和 [webui-shots.mjs](../../../../probes/cdp/webui-shots.mjs) 各自又手写了一套 WS CDP 循环。结果 `cdp:journeys` **没有任何 `HTTP >= 400` 网络失败断言**、没有单次 `send()` 超时、没有 WS 断线重连测试；[webui-preflight.mjs](../../../../probes/cdp/webui-preflight.mjs#L186-L188) 还把 `/api/pluginInventory/list` 返回 `404` 当作 `ok` 放行；[probe-service.mjs](../../../../probes/cdp/probe-service.mjs) 总是走 `tsx/esm` 源码态启动，测不到 built `lib/bin.js` 差异。
3. **`tests/client/` 与 `tests/host/` 仍有“自造假服务漂移”与假安全区**：
   - [cabinet-routes.spec.ts](../../../../tests/host/cabinet-routes.spec.ts) 与 [route-invariants-matrix.spec.ts](../../../../tests/host/route-invariants-matrix.spec.ts) 手搓 mock 了 4 个 DSH 服务（`connection` / `schedule` / `workspaceRegistry` / `sessionController`），其中 `route-invariants-matrix.spec.ts:111` 的 `schedule.list()` 返回 `[]`，**已经与 DSH 0.2.2 真实 `{ items, shown, total, limit, offset }` 返回契约发生形状漂移**；[cabinet-routes.spec.ts](../../../../tests/host/cabinet-routes.spec.ts) 还往系统 `os.tmpdir()` 写临时目录（违背 Gate 10 `runtime/tmp/` 原则）。
   - [real-cabinet-harness.ts](../../../../tests/host/helpers/real-cabinet-harness.ts) 默认 `baseGuards: false`、固定 `compression: 'none'`（Vitest 从未测过 `.jsonl.zstd` 落盘与冷恢复），且 `tests/fixtures/scenarios/` 仍只有 1 条 `open-matter-ask-sealed` 场景。
   - [slot-runtime-integration.spec.ts](../../../../tests/client/slot-runtime-integration.spec.ts) 的 Test #2 只测 `RemoteMock` + `runtime.remote` 本身，**零行本仓客户端代码参与**；[ux-invariants-contracts.spec.ts](../../../../tests/client/ux-invariants-contracts.spec.ts) 多处用手写空 `{ root: {}, effect: fn => fn() }` 充当 `ClientContext`，跳过真实生命周期卸载。
4. **`checks/verify/run.mjs` 与 `checks/eval/` 存在可实证的门禁/评测缺陷**：
   - **Gate 8 死同义反复**：[checks/verify/run.mjs:212-213](../../../../checks/verify/run.mjs#L212-L213) 把同一个 `packages/dsh-smart-assistant/headless.patch.yml` 同时传给 `headlessText` 和 `shippedHeadlessText`，使 `composition.mjs:144-148` 的一致性校验沦为空转；
   - **Gate 2 漏 `.tsx`**：[checks/verify/run.mjs:128-130](../../../../checks/verify/run.mjs#L128-L130) 给 `clientAntiPatternProblems` 只传 `['.ts']`（对比 Gate 8c 第 224 行是 `['.ts', '.tsx']`），若日后引入 `.tsx` 客户端文件会绕过路由与 XSS 守卫；
   - **私 mock 禁令未封死宿主层**：[architecture-boundary.mjs:452-458](../../../../checks/gates/architecture-boundary.mjs) 只禁了 `tools`/`agents`/`systemPrompt` 与客户端 3 项，放行了 `sessionController`/`workspaceRegistry`/`schedule`/`connection`/`sessionQuery`；
   - **Eval 过滤条件 Bug 与漂移**：[checks/eval/lib/harness-adapter.mjs:597](../../../../checks/eval/lib/harness-adapter.mjs#L597) 写了 `|| needle.length > 0`，导致非空查询永远命中全部 `seededHits`；`runSdkSubprocessTrial` 未调用 `assertConsumed()`；[checks/eval/lib/judge-calibration.mjs](../../../../checks/eval/lib/judge-calibration.mjs) 尚未接进 [checks/eval/run.mjs](../../../../checks/eval/run.mjs)；[checks/eval/suite.yaml](../../../../checks/eval/suite.yaml) 与 [checks/eval/README.md](../../../../checks/eval/README.md) 停在旧 SHA 与旧题数（7 簇 29 题 vs 实际 8 簇 31 题）。
5. **活态黑盒 & 静态门禁还留盲点**：
   - [tools/dev/dev-tab-diag/client.js](../../../../tools/dev/dev-tab-diag/client.js) 只拦了 `window.fetch`，**完全抓不到 `console.error` / `console.warn`、WebSocket `/api/remote.mux` 断连与 Remote mux RPC 报错**；
   - [tools/dev/instance.mjs](../../../../tools/dev/instance.mjs) 的 `ARTIFACT_ROOTS` 漏了 `tools/dev/dev-tab-diag/*`、`packages/dsh-smart-assistant/cordis.patch.yml` 与 `packs/executive-cabinet/**`，改完蓝图或调试插件后 `pnpm start` 仍可能误复用旧进程；
   - [tools/dev/dev-probe-core.mjs](../../../../tools/dev/dev-probe-core.mjs) 与 [probes/diagnose/diagnose-core.mjs](../../../../probes/diagnose/diagnose-core.mjs) 各自维护了一套手写多帧 zstd 解码器（前者甚至是 $O(N^2)$ 扫描）。
6. **`observability.ts` 的语义分裂与死 Schema**：
   - [packages/dsh-smart-assistant/src/host/observability.ts](../../../../packages/dsh-smart-assistant/src/host/observability.ts) 声明了 `plugin:cabinet/lifecycle` 却从未在生产代码里发射；第 14 行承诺「永不向 `ignorable: true` 插件记录写权威业务状态」，但 [roster-bridge.ts](../../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 第 696–725 行正反过来靠读 `plugin:cabinet/effort-override` 记录裁决推理档位是否可覆盖。

---

## 三、`vendor/dsh`（`0.2.2-rc.5`）二轮深挖高价值增量地图

剔除一轮已经借过的能力（`AppWebEntry` 基础组装、`RemoteMock`、`dsh-llm-mock-server`、`dsh-session-snapshot`、`pluginInventory/list`、`startup-*.log`、`ctx.logger.buffer`、`slot-walk` 等），二轮盘点整个 `vendor/dsh` 374 个包、`scripts/` 与 `apps/web/tests/` 后，**真正还没被本仓吃透的高价值原生能力**集中在下面 5 组（已核实 `packages/runtime-diagnostics/invariants` 为旧检出遗留空目录、无 `package.json`，不纳入）：

| 能力域 | `vendor/dsh` 原生载体（精确路径/包名） | 核心 API / 机制 | 能直接帮我们抓哪类逃逸？ |
|---|---|---|---|
| **1. 客户端活注册表 & 主题自省** | `packages/extensions/cordis-client-runner/src/client/providers.ts`、`packages/client/shortcuts/src/client/types.ts`、`packages/client/ui-context-menu/src/client/index.ts`、`packages/client/ui-input-trigger/src/client/contract.ts`、`packages/client/ui-theme/src/client/index.ts` | `ctx.slots.snapshot()`、`ctx.shortcuts.catalog` / `fixedCatalog`、`ctx.contextMenus.kinds` / `resolve()`、`ctx.inputTriggers`、`ctx.theme.exportInspectTokens()`；`apps/web/tests/additional-locales.e2e.ts` 8 语言遍历 | **`BUG-464/465/477/484/487` 类升版暗变**：在单测/组装态毫秒级盘点上游是否又偷偷注册了未声明的快捷键（`KeyP`）、上下文菜单（`session`）、`@` 输入触发器（`sessionReferenceResolver`）或废弃 CSS `--dsw-*` 变量。 |
| **2. 真实 Web E2E 四大模式（零 Playwright 可移植）** | `apps/web/tests/connection-recovery.e2e.ts`、`startup-rpc-budget.e2e.ts`、`composer-tab-geometry.e2e.ts`、`support.ts`（`collectWindowSurface` / `pinBrowserClock`）、`scaffold.ts`（`captureStableAria`） | ① 3× 强制 WS 断线恢复（`root.isConnected` + 草稿保留 + 零整页跳转）；② 启动/交互 RPC 请求计数预算与 `route` 并发时序拦截；③ `3 rAF` 稳定 + **`withPageStyle` CSS 负控注入防几何断言空转**；④ `collectWindowSurface()` 5 点 `elementFromPoint` + `-webkit-app-region` 命中检测 | **`BUG-479`（并发 409）、`BUG-487`（macOS 窗口拖拽遮挡）、`BUG-410/420`（WS/刷新恢复）、探针假绿/假红**。 |
| **3. 宿主真实服务边界与 Vitest 安全隔离** | `packages/host/webserver/src/index.ts`（`WebServer`）、`packages/api/gateway/src/index.ts`（`TypertGatewayService`）、`packages/boot/app-boot`（`bundlePatchPaths` / `composeEntries`）、`scripts/test-proxy-environment.ts`、`scripts/test-official-listing-guard.ts`、`scripts/coverage-fork-diagnostics.ts` | 用真实 `WebServer` + `Connection` + `ScheduleService` + `WorkspaceRegistry` 替代手搓 4 服务 mock；Vitest `setupFiles` 清理 Clash/squid 代理环境与硬阻断误触官方 `/models`；Worker 异常退出 JSON 归因 | **`BUG-466`（日程形状漂移）、`BUG-479`（真实 HTTP 并发竞争）、`BUG-477`（`bundlePatchPaths` 漏检上游新服务）**、本地/CI 代理污染导致的 flaky。 |
| **4. 0.2.2 开发者工具 & 环境/日志原生套件** | `packages/experimental/inspector/src/index.ts`（`ctx.inspector.cordis.getTree()` / `DSHInspector.getCordisTree` / `captureFetch`）、`packages/experimental/{session-inspector,client-ui-stats}`、`packages/session-query/session-log-export`（`formatSessionMarkdown`）、`packages/util/launch-environment`（`launchEnvironmentOf`） | DevTools 内嵌 Worker + Cordis 树协议查询；Markdown 无损导出可读会话日志；环境变量来源归因（`process \| project-env \| user-env`） | 告别手写 `diagnose` 字符串拼接与猜环境变量/代理来源；一键拉出活实例真实 Host+Client Cordis 树与阻塞依赖。 |
| **5. 零误报静态门禁与构建闭包守卫** | `scripts/verify-cordis-config.ts`、`scripts/publint-all.ts`、`scripts/verify-no-top-level-await.ts`、`.oxlintrc.json`（`no-restricted-properties: crypto.randomUUID` / `no-floating-promises` / `sonarjs`）、`scripts/AGENTS.md`（空语料自保） | ① `!!js` 元数据禁令 + `vm.Script` 语法校验 + `./client`↔`dsh.client` 对账；② 打包视图 `lib/**/*.js` 相对导入闭环检查；③ 禁浏览器 `crypto.randomUUID()`（纯 HTTP 局域网会炸！）；④ 门禁匹配 0 文件即报错 | 堵住 Postmortem 0002 类 YAML 陷阱、npm 打包漏文件、局域网非 HTTPS 崩盘，以及目录重构后门禁空跑假绿。 |

---

## 四、彻底做减法：二轮最顺手、最通畅的「精准补漏 5 件套」

不做大而全的搬运清单。沿着「**修掉一轮半落地盲洞 + 借入 0.2.2 最省力高杠杆武器 + 精确拦住 `BUG-464..488` 及历史同类逃逸**」做减法，收敛为以下 **5 件套**：

---

### 第 1 件 · 上游表面闭集雷达（直杀 P0 隔离击穿与升版暗变）
> **落点**：`tests/client/assembled-web-boot.{ts,spec.ts}` · `tests/host/cabinet-composition.spec.ts` · `tests/client/`（CSS Token 对账）

1. **在现有 [tests/client/helpers/assembled-web-boot.ts](../../../../tests/client/helpers/assembled-web-boot.ts) 挂载极薄只读探针插件**（不引入第二套源码态 `TestClient` 轨道）：
   - 在 `AppWebEntry` 激活后直接读取 DSH 0.2.2 原生活服务：`ctx.slots.snapshot()`、`ctx.shortcuts.catalog.getSnapshot()` + `fixedCatalog.getSnapshot()`、`ctx.contextMenus.kinds`（含对 `session` / `message` 目标的 `resolve()`）、以及挂载在 `conversation.hero` / `input` 上的触发器注册表。
   - **闭集断言**（直接锁死升版暗变与 `BUG-447/454/456/459/460/465/484`）：
     - 受保护/隔离对话（`cabinet-external` / `cabinet-sealed` / 临时对话）下，`contextMenus.resolve({ kind: 'session' })`、`/routine`、`/permission`、消息反馈/分叉入口、开发者开关均不可逃逸；
     - 所有 DSH 客户端注册的快捷键组合（如新出现的 `KeyP`）必须落在本仓已知处理白名单内；
     - 遍历 DSH 0.2.2 全部 **8 种语言**（`zh` / `en` / `de` / `ja` / `fr` / `es` / `ru` / `pt`）验设置净化与界面本地化非回退，并追加一次 `entry.dispose()` 后 DOM/样式清理验证。
2. **用 `bundlePatchPaths` 替代 [cabinet-composition.spec.ts](../../../../tests/host/cabinet-composition.spec.ts) 的手写 16 行 `HOST_PLANE`**：
   - 直接组合真实 `dsh-base` + `dsh-web-app` + 本仓 `cordis.patch.yml`，对激活后的宿主能力做**隔离面闭集审计**——一旦上游新版新增跨会话/跨工作区上下文注入服务（如 `0.2.2` 的 `sessionReferenceResolver`，`BUG-477` P0），测试立刻报「新增未裁决上游服务」，不再悄悄绿灯。
3. **补一条轻量的 `--dsw-*` CSS 变量与 CSS-module 选择器守卫**（~40 行）：
   - 对账 `src/client/` 引用的全部 `--dsw-*` 变量均存在于 `vendor/dsh/packages/client/{ui-theme,web}/src/**/*.css` 及 `ThemeRuntime.exportInspectTokens()` 集合中，禁止再出现 `--dsw-bg-elevated` / `--dsw-alias-border-subtle` 死令牌（`BUG-463/487`）；禁止新增脆弱的 `[class*="..."]` CSS-module 耦合选择器。

---

### 第 2 件 · CDP 单核收口 + DSH 0.2.2 四大浏览器模式移植（零 Playwright 依赖）
> **落点**：`probes/cdp/`（`cdp-driver.mjs` · `frozen-journeys-core.mjs` · `webui-frozen-journeys.mjs` · `webui-ux-walk.mjs` · `webui-preflight.mjs` · `geometry-invariants.mjs` · `probe-service.mjs`）

1. **把 [frozen-journeys-core.mjs](../../../../probes/cdp/frozen-journeys-core.mjs) 的自建 WS CDP 循环收编回 [cdp-driver.mjs](../../../../probes/cdp/cdp-driver.mjs)**：
   - 让 `cdp:journeys` 免费获得 `Network.enable`、HTTP `>= 400` `failedRequests` 绊线（直接抓 `BUG-479` 双击 `HTTP 409`、`BUG-480/482` 空提交 `HTTP 400`）与单指令超时；
   - 修复 [webui-preflight.mjs#L186-L188](../../../../probes/cdp/webui-preflight.mjs#L186-L188) 对 `/api/pluginInventory/list` 返回 `404` 静默放行的假绿；
   - 让 [probe-service.mjs](../../../../probes/cdp/probe-service.mjs) 支持优先走 built `lib/bin.js` 启动，缩小与发布态偏差。
2. **把已经写成死代码的 [prefix-proxy.mjs](../../../../probes/cdp/prefix-proxy.mjs) 真正接进 `cdp:journeys` / `walk:dirty` 可选或默认链路**，同步改掉探针脚本内部 `evaluate()` 中的根绝对 `fetch('/api/cabinet.state')`，让子路径反代真正在浏览器里跑通。
3. **从 `vendor/dsh/apps/web/tests/` 零依赖移植 4 个最管用的浏览器断言模式**：
   - **WS 闪断重连韧性**（借 `connection-recovery.e2e.ts`）：在 `prefix-proxy` 代理端强制断开 `/api/remote.mux` WebSocket（或 CDP `setNetworkOffline`）3 次，断言 `[data-slot="root"].isConnected === true`、`navigations === 0`、输入框未发送草稿不丢失且状态平滑恢复；
   - **浮层窗口拖拽穿透体检**（借 `support.ts:43` `collectWindowSurface()`）：检查浮层/菜单/Toast 是否携带 `data-window-drag-exclude` 且不与 `[data-window-drag]` 冲突（直接锁死 `BUG-487`）；
   - **并发双击单飞 + 冷启请求预算**（借 `startup-rpc-budget.e2e.ts`）：在关键保存动作上做同帧连击，断言无并发 `409`；冷启阶段统计 `/api/cabinet.*` 调用次数防轮询风暴；
   - **真机 `en-US` + `dark` 模式全页巡检 + `withPageStyle` 几何负控**（借 `additional-locales.e2e.ts` + `composer-tab-geometry.e2e.ts`）：为 `walk:dirty` 增加 `--lang en --scheme dark` 快速巡检模式（把 `allowCjk: false` 真放到真实 Chromium DOM 里跑一遍，直接拦 `BUG-454/455/484/485`），把页内常规主输入框全部纳入 `390×844` 宽度巡检（`BUG-483`），并效仿 `withPageStyle` 为 `geometry-invariants.mjs` 配一轮注入坏样式的负控测试证明尺子真能拦人。
   - **探索式脏态跨面板闭环检查**（借 `BUG-478` 教训）：在 `walk:dirty` 脏态下强制对账「左栏红点角标总数 == 目标面板待处理卡片可见数」与「外源提案/冲突在各入口均有可直达确认路径（零报错死胡同 `BUG-473/478`）」。

---

### 第 3 件 · 宿主真服务路线与多轮不动点扩展 + Vitest 进程卫生
> **落点**：`tests/host/`（`cabinet-routes` / `route-invariants-matrix` / `real-cabinet-harness` / `scenario-transcript`）· `checks/test/preload.mjs` · `checks/eval/lib/harness-adapter.mjs`

1. **用真 DSH HTTP/路由栈取代 4 服务手搓 Mock，并补并发 RMW 竞态测试**：
   - 为 `/api/cabinet.*` 路由建一条轻量真栈集成测试（真实 `@deepseek-ai/dsh-host-webserver` + `@deepseek-ai/dsh-api-gateway` `Connection` + 真实 `ScheduleService` / `WorkspaceRegistry`），替换/兜底 [cabinet-routes.spec.ts](../../../../tests/host/cabinet-routes.spec.ts) 与 [route-invariants-matrix.spec.ts](../../../../tests/host/route-invariants-matrix.spec.ts)（顺带清理 `route-invariants-matrix.spec.ts:111` 已漂移的 `schedule.list()` mock 形状与 `cabinet-routes.spec.ts` `os.tmpdir()` 越界）；
   - 对 `/api/cabinet.seat`、`/api/cabinet.matter`、`/api/cabinet.file` 跑 `Promise.all` 并发写竞争矩阵，核验 `HTTP 409` 乐观锁与原子落盘无损毁。
2. **让 [real-cabinet-harness.ts](../../../../tests/host/helpers/real-cabinet-harness.ts) 默认更贴近生产，并扩充 3 条高风险多轮不动点剧本**：
   - 将默认 `baseGuards` 设为 `true`（仅个别明确需要关闭的边界单测显式传 `false`），并增加一条 `.jsonl.zstd` 压缩会话持久化与冷恢复测试（打破 `compression: 'none'` 单一盲区）；
   - 在 [tests/fixtures/scenarios/](../../../../tests/fixtures/scenarios/) 从 1 条扩充到 **4 条** Rung-5 归一化不动点转录（用 `dsh-llm-replay` `ReplayOverrideDoc` 与 `dsh-session-snapshot` `captureExpectedWorkspaceSnapshot` 验磁盘终态）：
     1. 既有 `open-matter-ask-sealed`；
     2. **IFC 硬拒 + 外源不可信记忆隔离**；
     3. **`ask_user_question`（`timed`）超时转 `continued` 与恢复**（锁死 `BUG-419`）；
     4. **`cabinet-external` 越权调用 `sessionReferenceResolver` / `schedule_create` 拒绝场景**（锁死 `BUG-477`）。
3. **移植 Vitest 安全双件套 + 修补 Eval 已知缺陷**：
   - 把 `vendor/dsh/scripts/` 的 [test-proxy-environment.ts](../../../../vendor/dsh/scripts/test-proxy-environment.ts) 与 [test-official-listing-guard.ts](../../../../vendor/dsh/scripts/test-official-listing-guard.ts) 精简并入 [checks/test/preload.mjs](../../../../checks/test/preload.mjs)（~40 行），隔离本地代理环境变量污染并防止单元测试误击真实 `api.deepseek.com/models`；
   - 修复 [checks/eval/lib/harness-adapter.mjs#L597](../../../../checks/eval/lib/harness-adapter.mjs#L597) `|| needle.length > 0` 过滤 Bug 与 `runSdkSubprocessTrial` 漏调 `assertConsumed()`，并决定 [judge-calibration.mjs](../../../../checks/eval/lib/judge-calibration.mjs) 的接线与 `README.md`/`suite.yaml` 同步。

---

### 第 4 件 · 活态与离线排障升级（「接通 0.2.2 检视器、补黑盒盲洞、去重复代码」）
> **落点**：`tools/dev/`（`dev-tab-diag` · `dev-probe-core.mjs` · `instance.mjs` · `overlays/debug.overlay.yml`）· `probes/diagnose/` · `src/host/observability.ts`

1. **补齐 `@dsh-dev/tab-diag` 客户端黑盒最后三块盲区**：
   - 在 [tools/dev/dev-tab-diag/client.js](../../../../tools/dev/dev-tab-diag/client.js) 轻量旁路 `console.error` / `console.warn`、WebSocket `/api/remote.mux` `close`/`error` 与异常重连，以及 Remote mux 请求失败，与现有 `fetch` 异常一并落进 `dev-blackbox.jsonl` 与 `/api/dev-diag/snapshot`。
2. **把 [debug.overlay.yml](../../../../tools/dev/overlays/debug.overlay.yml) 从“能挂但没人测”变成一键可用的开发调试道**：
   - 提供 `pnpm start --debug`（或 `pnpm dev:debug`）+ 一条无密钥冒烟，证明 `@deepseek-ai/dsh-experimental-inspector`、`@deepseek-ai/dsh-experimental-session-inspector` 与 `@deepseek-ai/dsh-experimental-client-ui-stats` 在本仓配置下零 `web boot: warning` 激活；
   - 当开发实例开启 `debug.overlay.yml` 时，让 `pnpm dev:probe` 可选通过 Inspector 查询 `DSHInspector.getCordisTree`（或 `ctx.inspector.cordis.getTree()`），一眼揪出挂起的 Service/Fiber 阻塞链。
3. **复用 DSH 原生能力瘦身排障工具与补齐失效追踪**：
   - 合并 [dev-probe-core.mjs](../../../../tools/dev/dev-probe-core.mjs)（O(N²)）与 [diagnose-core.mjs](../../../../probes/diagnose/diagnose-core.mjs) 重复手写的两套多帧 zstd 解码器；
   - 在 `pnpm diagnose` / `checks/eval` 失败报告中按需复用 `@deepseek-ai/dsh-session-log-export` 的 `formatSessionMarkdown`，并在 `/cabinet-diagnostics` 与 `dev:probe` 展示 `@deepseek-ai/dsh-launch-environment` 的 `launchEnvironmentOf(ctx)`（瞬间分辨代理/环境变量来自进程、`.env` 还是用户配置）；
   - 把 `tools/dev/dev-tab-diag/`、`packages/dsh-smart-assistant/cordis.patch.yml`、`packs/executive-cabinet/` 补进 [tools/dev/instance.mjs](../../../../tools/dev/instance.mjs) 的 `ARTIFACT_ROOTS`，终结改配置后 `pnpm start` 误复用旧实例；
   - 清理 [observability.ts](../../../../packages/dsh-smart-assistant/src/host/observability.ts) 的死 Schema `plugin:cabinet/lifecycle`，并厘清 `plugin:cabinet/effort-override`（若业务继续依赖它判定用户手选与宿主默认，应从 `ignorable` trace 转成显式事件或修正注释契约，不再自相矛盾）。

---

### 第 5 件 · 现有门禁止漏 + 4 条零误报 DSH 0.2.2 静态守卫（不新增门禁编号）
> **落点**：`checks/verify/run.mjs` · `checks/gates/{architecture-boundary,composition,self-containment}.mjs` · `checks/test/run.mjs`

1. **先堵住本仓现役门禁的 3 个真漏洞**（立即可做且零误报）：
   - 修复 [checks/verify/run.mjs#L212-L213](../../../../checks/verify/run.mjs#L212-L213) Gate 8 把同一个 `headless.patch.yml` 传两次的同义反复；
   - 修复 [checks/verify/run.mjs#L128-L130](../../../../checks/verify/run.mjs#L128-L130) Gate 2 `clientAntiPatternProblems` 漏扫 `.tsx` 文件；
   - 收紧 [architecture-boundary.mjs](../../../../checks/gates/architecture-boundary.mjs) 私 mock 禁令，把 `sessionController` / `workspaceRegistry` / `schedule` / `connection` / `sessionQuery` 纳入白名单外禁止手搓范围。
2. **并入 4 条来自 `vendor/dsh` 的极轻零误报静态守卫**（继续保持 16 个门禁编号不变）：
   - **Cordis YAML 元数据与 `disabled: !!js` 语法守卫**（借 `verify-cordis-config.ts` / Postmortem 0002）：禁止 `!!js` 出现在非插值字段（`id`/`name`/`group`/`inject`/`isolate`），用 `new vm.Script` 预编译校验 `disabled: !!js`，核对 `./client` 导出与 `dsh.client` 声明一致，防止主机面与预设面行 ID 碰撞；
   - **发布包文件闭合检查**（借 `publint-all.ts`）：扫描打包态 `lib/**/*.js` 的全部相对 `import`/`export`/`require`，确认目标文件 100% 落在 `package.json` `files` 发布视图内，彻底防打包漏文件；
   - **浏览器 `crypto.randomUUID()` 禁令 + 模块顶层 `await` 守卫**（借 `.oxlintrc.json` & `verify-no-top-level-await.ts`）：防止局域网非 HTTPS 环境下 `crypto.randomUUID()` 静默报错，防止客户端/插件顶层 `await` 拖死 Loader 或触发经典脚本降级失败；
   - **门禁「空语料自保」+ 测试 Worker 崩退归因**（借 `scripts/AGENTS.md` + `coverage-fork-diagnostics.ts`）：所有扫描型门禁强制断言匹配文件数 `> 0`（目录重构永不导致门禁空转假绿）；在 [checks/test/run.mjs](../../../../checks/test/run.mjs) 为 Vitest 子进程挂载异常退出诊断摘要。

---

## 五、按目录归位总览与建议推进节奏（仅规划参考，本轮零改动）

| 落地目录 | 对应二轮补漏动作 | 预期可提前在本地毫秒/秒级挡住的高危逃逸 |
|---|---|---|
| **`tests/client/`** | 组装态挂载只读注册表探针（`slots` / `shortcuts` / `contextMenus` / `inputTriggers`）、8 语言遍历 + `dispose()`、CSS `--dsw-*` 对账、清除裸假 `ClientContext` | `BUG-464/465/467/484/485/487`、0.2.1 全部壳层接缝逃逸 |
| **`tests/host/`** | `bundlePatchPaths` 闭集新服务报警、真 `WebServer`/`Connection` 路由 + 并发 `409` RMW 矩阵、`baseGuards: true` 默认化 + `.jsonl.zstd`、Rung-5 场景由 1 条扩至 4 条 | **`BUG-477`（P0）**、`BUG-466/479/419/445/450..452`、宿主契约漂移 |
| **`probes/cdp/`** | `frozen-journeys-core` 并回 `cdp-driver`（补 `failedRequests`）、真接 `prefix-proxy.mjs`、移植 WS 3× 闪断 / `collectWindowSurface` / 并发双击与请求预算 / `walk:dirty --lang en --scheme dark` + 跨面板角标对账、修 `preflight` 404 假绿 | `BUG-473/476/478/479/480/482/483/486/487/488` |
| **`tools/dev/` & `probes/diagnose/`** | `tab-diag` 补抓 `console` / WS / RPC、`debug.overlay.yml` 冒烟 + `DSHInspector.getCordisTree`、`launchEnvironmentOf` + `formatSessionMarkdown`、合并 zstd 解码器、修 `instance.mjs` 失效根与 `observability.ts` 死/矛盾 Schema | 本地排障黑盒失明、改配置误复用旧实例、诊断重复轮子 |
| **`checks/`** | 修 Gate 8 同义反复 / Gate 2 漏 `.tsx` / Eval 过滤 Bug `|| needle.length > 0`；并入 Cordis YAML / 发布闭合 / `crypto.randomUUID` & 顶层 `await` / 空语料自保；`preload.mjs` 接 proxy/listing 隔离 | 门禁空转、代理/外网测试污染、打包断链、非 HTTPS 崩盘 |

**建议分批节奏（由高性价比到深层巩固）**：
- **Batch 1（修旧病 + 立雷达，投入最小、止血最快）**：修掉门禁/Eval/Preflight/Instance 的 5 处实锤漏洞 + 上线第 1 件「上游表面闭集雷达（组装态注册表 + `bundlePatchPaths` + `--dsw-*` 对账）」+ `preload.mjs` 代理/官方接口守卫。
- **Batch 2（CDP 单核收口 + 真实浏览器四大防线）**：统一 `cdp-driver` 补齐 `HTTP >= 400` 绊线、真正接通 `prefix-proxy.mjs`、补齐 WS 断线恢复 + `en/dark` + `collectWindowSurface` + 跨面板角标/空态闭环。
- **Batch 3（宿主真栈路由 + 多轮不动点 + 排障收口）**：`cabinet-routes` 真栈并发矩阵、Rung-5 扩至 4 剧本 + `.jsonl.zstd`、`tab-diag`/`debug.overlay`/`observability.ts` 收口。

---

## 六、二轮继续坚持「不借鉴 / 明确砍掉」清单

遵循 [`docs/testing.md`](../../../../docs/testing.md) §八与仓规，以下上游能力**在二轮调研中依然明确拒绝**，防止过度工程化：

1. **不用 Playwright 替换 `probes/cdp/cdp-driver.mjs`**：继续遵守零重包原则——只移植 `apps/web/tests/` 的**验证模式**（WS 断线、`collectWindowSurface`、RPC 预算、`withPageStyle` 负控、8 语言覆盖），不引入 Playwright 二进制下载链。
2. **不双轨引入源码态 `TestClient`（`dsh-client-test-runtime/src/assembly`）**：已有基于 `AppWebEntry` 的产物态组装测试且更贴近发布态 `lib/client/index.js`，只需在现有组装器里挂观察插件即可，绝不维护两套客户端组装环境。
3. **不引入 per-file 100% 覆盖率 KPI 与 `e2e retry: 2`**：覆盖率门禁易诱发水测，重试机制会掩盖并发与状态收敛缺陷（非确定性继续走 `repeat >= 3` + `pass@k`/`pass^k`）。
4. **不引入 `benchmarks/`、`vitest.web-stress`、`vitest.web.perf`、`dsh-loader-smoke`**：分别属于平台级长会话压测/cgroup 内存压测或带独立 `bin` 示例的冒烟底座，与本插件形态及成本预算不匹配。
5. **不引入 `session-log-deepseek` / `@deepseek-ai/dsh-otel` / `product-telemetry-otel` 外发遥测，不把 `experimental-inspector` 写进生产 `cordis.patch.yml`**：守住 `cabinet-sealed` 物理离线隐私承诺与核心包零实验包红线。
6. **不照搬 `verify-client-ui-i18n.ts`（361 行英文硬编码 AST 规则）与 `persistence-changes.ts`（935 行）**：前者对本仓中英双语混合界面误报率极高（用第 1/2 件的真实 8 语言组装态 + `en-US` CDP `allowCjk: false` 取代更准）；后者面向底层平台格式跨大版本迁移，体量过重。
7. **不强制把 `execute-tool.ts` 重写为 `@deepseek-ai/dsh-tool-testkit`**：现有 35 行工具执行助手已足够薄且稳定，重写无净收益。

---

## 七、留给 Owner 拍板的 3 个决策问题

1. **Batch 1–3 是否全按「5 件套」口径立卡推进，还是优先只先批 Batch 1（修既有门禁/Eval Bug + 上游表面闭集雷达）与 Batch 2（CDP 统一与 WS/反代/en-dark 真机补洞）？**
2. **关于 `observability.ts` 的 `plugin:cabinet/effort-override`**：当前 [roster-bridge.ts](../../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 用它判定用户手选与宿主默认，与 `observability.ts:14`「不向 `ignorable: true` 记录写业务状态」的声明矛盾；二轮清理时你倾向**① 改用正式会话元事件/侧车存储并严格保留 `ignorable: true` 纯观测边界**，还是**② 显式修改 docstring 允许这 1 个例外**？
3. **关于 [checks/eval/lib/judge-calibration.mjs](../../../../checks/eval/lib/judge-calibration.mjs)**：二轮顺手清理 `checks/eval/` 时，是否要把它正式接进 `pnpm eval -- --mode live` 的离线建议队列（仅输出不阻断 PR），还是继续暂存库里暂不启用 Judge？
