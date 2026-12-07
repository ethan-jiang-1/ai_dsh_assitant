---
topic: 跨 0.2.1→0.2.2 历史逃逸 Bug 复盘与 DSH 0.2.2 最顺手 4 件套落地蓝图
intent: 回溯本仓 BUG-095..463 全历史逃逸模式，实测校验 DSH 0.2.2 原生能力在本仓目录/构建/Vitest 拓扑下的“零摩擦通畅度”，做彻底减法，只保留最顺手、最稳、插上就见效的 4 件套，并精确落位到 tools/、probes/、tests/、checks/（仍仅做研究，待拍板后再立卡落地）
---

# 跨 0.2.1 → 0.2.2 历史逃逸复盘：只留最顺手的 4 件 DSH 0.2.2 原生能力与精确落点

> **收敛目标**：不要大而全的愿望单，只回答一件事——**回顾本仓从 DSH 0.2.1 到 0.2.2 历史上所有靠端到端/实机审计才抓出来的逃逸 Bug，DSH 0.2.2 有哪几件「原生自带、零重依赖、插进本仓 `tools/` / `probes/` / `tests/` 立刻通畅好用」的能力能直接接管这些逃逸面？**
> **实测前提**：所有推荐项均已核验本仓真实环境（`vendor/dsh/packages/client/*/lib/client.js` 已有 66 份现成构建产物、`tsconfig.tsx.json` 与 `vitest.config.ts` 已自动别名全部 11 个目标 `@deepseek-ai/*` 包、`dev-probe-core.mjs` 已有现成 cookie 鉴权 `fetch`、`assembled-boot.ts` 无 jsdom 私有 API 依赖可兼容 `happy-dom`）。

---

## 一、历史端到端逃逸账本（`BUG-095..463`，跨 0.2.1 与 0.2.2）

拉通本仓 `git log --grep="BUG-"` 全历史（350+ 缺陷），把「纯核单测本来就能拦」的扣掉，真正靠**实机端到端走查 / 人工探索审计**才抓出来的历史逃逸，反复爆发的其实就 **4 张老面孔**：

| 历史逃逸家族 | 0.2.1 时代真案例 | 0.2.2 时代真案例 | 为什么总是靠人工/E2E 才抓到？ |
|---|---|---|---|
| **家族 1：客户端 × DSH 原生壳层接缝**（最高频，~50% 逃逸） | `BUG-126..131`（专席首屏/缺 CSS/页签滚动/原生 effort 同步）<br>`BUG-209..241`（顶栏/状态同步/快捷键/双语文案/原生槽位/表单）<br>`BUG-395..408`（导航/视觉布局/toast 序列化/双语/目录选择器）<br>`BUG-425..439`（待办/交付物/搬家/客户端 UX） | `BUG-453..463`（`[inert]` 窄屏抽屉、`developer-tools` 泄漏、8 语言/语义主题、Header `contextmenu`、Automations `+New` 路由） | `tests/client/` 一直停在**单槽 `SlotTestRuntime` + 手写假契约**，从没把真实构建的 `lib/client/index.js` 放进真实 `dsh-web-app` 壳层里跑过；只能靠慢速 Chrome 走查撞运气。 |
| **家族 2：多席 / 专事 / 日程 / 轮询有状态收敛** | `BUG-109..114`（交付契约/待拍板/例程触发）<br>`BUG-125`、`BUG-159..160`（事项回检/RMW 并发）<br>`BUG-163`（搬家停席/归档杀派单）<br>`BUG-398..400, 418..420, 424`（轮询/Store 并发/专事生命周期） | `BUG-445..446`（0.2.2 暂停日程重复、reasoningEffort 自锁）<br>`BUG-450..452`（idle 专事挂「办理中」、错戳派单劫持交付物、脏 `pendingItems`） | 宿主测试以“单轮顺利流”为主，缺少**与生产 `dsh-base` 护栏一致的宿主环境**，以及**中途取消 / 线级断流 / WS 闪断重连**破坏性测试。 |
| **家族 3：真进程启动、配置、权限与静默降级** | `BUG-154..156`（损坏侧车/引导序/实例账本）<br>`BUG-168/172`（硬守卫/headless 对齐）<br>`BUG-173`（脏 pid 文件）、`BUG-176`（宿主崩溃）<br>`BUG-440`（profile 主题契约） | `BUG-447..449`（`/permission` 泄漏、SDK eval 隔离、SSRF IPv6）<br>外加本轮实证抓获的 **CDP 放过 `web boot: warning`** | 真实 `dsh web` 启动对可选插件只打 `warning` 不崩进程；`webui-preflight` 靠扫 JS 正则猜健康度，没读宿主真实 Fiber 状态；CDP 只拦 `console.error` 放过静默降级。 |
| **家族 4：多席活态与离线排障现场还原** | `BUG-132`（`--cabinet` 漏扫分话题专事）<br>`BUG-162/164`（派单来源漂移/脏 matters/zstd 容错） | 本轮实证抓获：**`dev-tab-diag` 漏 `ctx.logger.buffer` 早启日志**；**`dev:probe` 未读 `startup-*.log`** | 排障探针看不到早启阶段的 `WARN/ERROR`、看不到启动崩盘全量报告、也看不到席位是否正在反复撞工具墙。 |

---

## 二、彻底做减法：只留「特别好用、特别通畅」的 4 件 DSH 0.2.2 原生能力

筛掉一切高摩擦、低 ROI、或与本仓重依赖红线冲突的选项后，真正**插上就顺滑好用、零新重包、直接打穿上述 4 大历史逃逸家族**的，就是这 **4 件套**：

---

### 第 1 件（落 `tests/client/`）· 产物态全客户端极速真壳组装

- **借什么（DSH 0.2.2 原生）**：
  - `@deepseek-ai/dsh-client-web`（`AppWebEntry`）+ `@deepseek-ai/dsh-client-modules`（`orderByModuleGraph`、`bootInjections`）
  - `@deepseek-ai/dsh-remote-mock`（`RemoteMock` + `assertNoUnmatched()`）+ `@deepseek-ai/dsh-client-test-runtime/src/assembly/remote-default-responses.ts`
  - 参考蓝本：[`vendor/dsh/apps/web/tests/assembled-boot.ts`](../../../vendor/dsh/apps/web/tests/assembled-boot.ts)（已核验纯标准 DOM，无 jsdom 私有 API）
- **为什么现在「特别通畅」**：
  - `bash tools/dev/prepare.sh` 已产出全部 **66 个** `vendor/dsh/packages/client/*/lib/client.js`；
  - `tsconfig.tsx.json` + `vitest.config.ts` 已自动别名全部目标包；
  - 本仓 `packages/dsh-smart-assistant/lib/client/index.js` 本身就是 classic-script，直接作为最后一个 bundle 拼进 `dsh-base + dsh-web-app` 图里，经生产 `AppWebEntry` + `window.__DSH_TRANSPORT__ = { rpc: mock.rpc }` 在现有 `happy-dom` 中 **~2 秒跑完真壳组装**（零 Chrome、零新依赖）。
- **直接消灭的历史逃逸**：家族 1（`BUG-126..131` / `BUG-209..241` / `BUG-395..408` / `BUG-453..463`）。真实 `ui-layout` `[inert]` 抽屉、`ui-settings-general` `developer-tools` 遮蔽、8 套 DSH locale、`ui-context-menu` Header 目标、`ui-schedule` Automations 页、以及 `web boot: warning === []` 全部左移到毫秒级 `pnpm test:spec`。
- **精确落点**：
  - 新增 [`tests/client/helpers/assembled-web-boot.ts`](../../../tests/client/helpers/)（~120 行：加载 66 份上游 built `client.js` + 本仓 `lib/client/index.js`、挂载 `RemoteMock` + 本地 `api/cabinet.*` mock、强制断言零 `web boot: warning` 与 `assertNoUnmatched()`）
  - 新增 [`tests/client/assembled-web-boot.spec.ts`](../../../tests/client/)（覆盖全壳激活、8 语言切换、`settings.general.item` 遮蔽、窄屏 `[inert]` 抽屉、Header 右键与 Automations 路由、WS `mock.streams.fail` 断流重连不丢态）。

---

### 第 2 件（落 `tools/dev/` + `probes/cdp/` + `probes/diagnose/`）· 零依赖活态侦测与排障 5 处直连

全都是 DSH 0.2.2 **默认已经开着/已经写盘**的原生能力，零新包、每处只需 **3–30 行代码**，即插即爽：

| # | 借什么（DSH 0.2.2 原生） | 为什么顺畅 | 精确落点与代码量 | 解决什么痛点 |
|---|---|---|---|---|
| **2a** | **`POST /api/pluginInventory/list`**（`dsh-web-app` 默认已挂 `@deepseek-ai/dsh-host-plugin-inventory`） | `dev-probe-core.mjs:404` 已有现成 cookie 鉴权 `fetch`！ | • `tools/dev/dev-probe-core.mjs`（~25 行）<br>• `probes/cdp/webui-preflight.mjs`（~20 行） | 直接读宿主真实 Fiber `phase`（`active`/`pending`/`failed` + 启动报错）与三档预设 `agentPresets` 展开状态，彻底取代“扫 JS 正则猜插件活没活”（家族 3）。 |
| **2b** | **`<DSH_HOME>/logs/startup-*.log`**（0.2.2 CLI `StartupError` 自动 `0600` 落盘完整错误树与缺失 `inject`） | 纯 `node:fs` 读目录最新 1–3 份脱敏 | • `tools/dev/dev-probe-core.mjs`（~25 行） | `pnpm diagnose --live` / `pnpm dev:probe` 启动挂掉时一键吐出真死因，不用人工翻临时终端（家族 3/4）。 |
| **2c** | **Cordis `ctx.logger.buffer` 启动窗回放**（参考 `web-failure-matrix.expected.e2e.ts:52`） | Cordis 0.2.2 原生数组，加 3 行即通 | • `tools/dev/dev-tab-diag/index.js`（~5 行）<br>• `packages/dsh-smart-assistant/src/host/observability.ts`（~5 行，顺修 `WARN(1)` 注释） | 立刻补上 `dev-tab-diag` 晚激活丢失早启 `WARN/ERROR` 的现役日志黑洞（家族 4）。 |
| **2d** | **`@deepseek-ai/dsh-experimental-client-ui-stats`**（`lib/client.js` 已编好） | 纯开发态 overlay，不进生产包（守 Gate 8） | • `tools/dev/overlays/debug.overlay.yml`（+3 行） | 开 `debug.overlay.yml` 立即可在 Web 顶栏看每 Turn/Step 的 TTFT、缓存命中率、Context delta、Compaction/Retry/Prune 明细。 |
| **2e** | **`repeat-tool-reminder` 原生循环信号**（`dsh-base` 0.2.2 默认开启） | 纯读会话 JSONL `source.kind === 'repeat-tool-reminder'` | • `probes/diagnose/diagnose-core.mjs`（~12 行） | 新增第 14 类原生异味，零误报抓出席位反复撞 IFC/权限/只读墙死循环（家族 4）。 |

---

### 第 3 件（落 `probes/cdp/` + `tests/host/`）· 现有 CDP 与宿主测试的「反假绿 & 真实故障」直插升级

**不引入 Playwright**，把 DSH 0.2.2 端到端测试里最管用的 4 个小模块直接插进现有 `probes/cdp/` 与 `tests/host/`：

| # | 借什么（DSH 0.2.2 模式/包） | 精确落点 | 消灭什么历史逃逸 |
|---|---|---|---|
| **3a** | **`watchConsole` 4 模式警告绊线** + reload 精准豁免（`scaffold.ts:1789-1812`） | `probes/cdp/frozen-journeys-core.mjs`（~15 行）<br>`probes/cdp/webui-ux-walk.mjs`（~10 行） | 彻底堵死“只报 `console.error` 放过 `web boot: warning`（可选插件未激活）与 `gap repair`/`discontinuous`（WS 静默补洞）”（家族 3）。 |
| **3b** | **`ringCutBy` 物理焦点环裁切检测**（`focus-rings.e2e.ts:59-95`）+ **固定推进时钟** | `probes/cdp/geometry-invariants.mjs`（~20 行新增第 9 项）<br>`probes/cdp/frozen-journeys-core.mjs`（~15 行） | 自动抓 `overflow: hidden` 裁切键盘焦点环（家族 1）；消除种子日期跨午夜/跨月相对时间抖动。 |
| **3c** | **`startPrefixProxy` 反代子路径夹具**（`prefix-proxy.ts`，138 行零外部包 `node:http`+`node:net`） | `probes/cdp/prefix-proxy.mjs` + `probes/cdp/webui-frozen-journeys.mjs`（或独立轻量冒烟） | 一次性真实验证 `/dsh/` 非根前缀反代下所有 `api/cabinet.*`、Cookie `Path` 与 WebSocket Upgrade（家族 1/3）。 |
| **3d** | **`dsh-base` 3 护栏对齐 + `dsh-llm-mock-server` 线级混沌 + 中途 `agent.cancel`**（`contract-regressions.spec.ts`） | `tests/host/helpers/real-cabinet-harness.ts`（可选挂载 `session-checkpoint-policy` / `timeout-policy` / `repeat-tool-reminder`）<br>`tests/host/real-loop-replay-and-chaos.spec.ts` & `coordinator-failure-matrix.spec.ts` | 用 `partial_disconnect`/`partial_eof`/`malformed_event` + 固定 `seed` `random` + 工具执行中途 `agent.cancel` 压测 Lobby→Matter→Sealed，直接锁死 `BUG-450..452`（专事收敛与交付物归属）和 `BUG-445` 类状态漂移（家族 2）。 |

---

### 第 4 件（落 `tests/host/` + `tests/composition/` + `checks/gates/`）· 3 道极轻「升版防静默腐化」闸门

每次升 `vendor/dsh` pin 或 `DSH_SNAPSHOT=refresh` 时最怕“悄悄坏了还全绿”，只选 3 个零误报、维护成本近乎为零的轻锁：

| # | 借什么（DSH 0.2.2 机制） | 精确落点 | 守住什么 |
|---|---|---|---|
| **4a** | **Postmortem 0002 `UNKNOWN_TOOL` 反金样投毒守卫** + `captureExpectedWorkspaceSnapshot` | `tests/host/scenario-transcript.spec.ts`（~15 行） | 禁止 `refresh` 或 `replay` 把 `UNKNOWN_TOOL` / 未声明的 `isError: true` 工具失败固化成“预期金样”；并同步核验磁盘终态目录树。 |
| **4b** | **`generateConfigSchema`（`--dump-config-schema`）无副作用校验** | `tests/composition/v2-bundle.spec.ts`（~25 行） | 不执行 `apply()` 即验证 `cabinet-host` / `cabinet-roster` 的 Schemastery `Config` 投影 JSON Schema 2020-12 零 `x-cordis` 警告。 |
| **4c** | **2 条零误报 TS AST 核验**（借 `slot-walk.ts` + `verify-client-route-resolution.ts`） | 并入 `checks/gates/composition.mjs`（Gate 8）与 `architecture-boundary.mjs`（Gate 4），**不增门禁号** | ① 核验本仓所有 `slots.register` 目标键均存在于 `vendor/dsh` 真实 `SlotMap`（升 pin 改名毫秒级爆红）；② 机械锁死 `src/client/` 文档相对路径 `api/cabinet.*` 不退化成 `/api/...`。 |

---

## 三、明确砍掉（为什么不放进落地清单）

按「特别好用、特别通畅」标准，把前两轮提到但**当前性价比不够高或有维护摩擦**的项果断砍掉（后续真遇到痛点再按需拿，不预支复杂度）：

| 砍掉的项 | 为什么砍 |
|---|---|
| 源码态 `dsh-client-test-runtime/src/assembly`（`TestClient`） | 已被第 1 件**产物态 `assembled-boot`** 完整替代，且产物态直接验真发布的 `lib/client/index.js`，不双轨维护。 |
| 全量迁移到 `@deepseek-ai/dsh-tool-testkit` | 现有 `tests/host/helpers/execute-tool.ts` 仅 35 行，很稳很轻，硬迁无净收益。 |
| 在生产宿主代码里侵入调用 `ctx.inspector.publish` | 第 2 件的 `pluginInventory/list` + `client-ui-stats` + `session-inspector` + `ctx.logger.buffer` 已零侵入覆盖 95% 排障场景，不必污染生产路径。 |
| 照搬 935 行 `persistence-changes.ts` / 361 行 `verify-client-ui-i18n.ts` | 前者过重；后者对中英混排文案规则较易误报，不如现有 `ux-invariants-contracts.spec.ts` + 第 1 件 8 语言真壳测试来得直白零误报。 |
| 引入 Playwright / per-file 100% 覆盖率 / e2e `retry: 2` / `benchmarks/` / OTel 遥测 / `dsh-loader-smoke` | 与本仓零重依赖、反假绿、隐私封密宪法正面冲突，永久拒用。 |

---

## 四、落地全貌一览（按目录归位，总工作量 ~2–3 天即可全线打通）

| 目标目录 | 落地改动（极精简、零重包） | 对应件号 |
|---|---|---|
| **`tools/dev/`** | `dev-probe-core.mjs`（接 `pluginInventory/list` + `startup-*.log`）、`dev-tab-diag/index.js`（回放 `ctx.logger.buffer`）、`overlays/debug.overlay.yml`（+`client-ui-stats`） | 第 2 件 |
| **`probes/`** | `probes/cdp/webui-preflight.mjs`（验 `pluginInventory/list` `phase === 'active'`）、`frozen-journeys-core.mjs` & `webui-ux-walk.mjs`（`watchConsole` 4 模式警告绊线 + 固定时钟）、`geometry-invariants.mjs`（+`ringCutBy`）、`prefix-proxy.mjs`、`probes/diagnose/diagnose-core.mjs`（+`repeat-tool-reminder` 异味） | 第 2、3 件 |
| **`tests/`** | `tests/client/assembled-web-boot.{ts,spec.ts}`（产物态真壳组装 + `RemoteMock`）、`tests/host/{real-cabinet-harness,real-loop-replay-and-chaos,coordinator-failure-matrix,scenario-transcript}.spec.ts`（3 护栏 + 线级混沌 + 中途取消 + `UNKNOWN_TOOL` 守卫）、`tests/composition/v2-bundle.spec.ts`（`--dump-config-schema`） | 第 1、3、4 件 |
| **`checks/gates/`** | 并入既有 Gate 4 / Gate 8：`SlotMap` 键存在性 + `src/client/` 文档相对路径 2 条零误报 AST 规则（配 `tests/checks/` 负控红测） | 第 4 件 |

> **下一步**：本调研仍只停留在 `_backlog/research/`，未修改任何源码/测试/探针/工具文件。只要你拍板“按这套 4 件套（或其中哪几件）开工”，下一步即可按规则在 `_backlog/issues/` 建收口卡与切片台账并逐刀落地、逐项先红后绿验收。
