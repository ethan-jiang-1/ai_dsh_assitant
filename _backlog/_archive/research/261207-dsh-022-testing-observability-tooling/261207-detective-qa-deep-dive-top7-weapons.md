---
topic: DSH 0.2.2 侦探级 QA 复盘：从真实逃逸缺陷反推「最优 7 件原生武器」
intent: 在首轮全景盘点之上，从 Agent 质量把控与侦探 QA 视角切入——先解剖本仓近期 19 个真实逃逸缺陷（BUG-445..463）及源码中当场抓获的 2 处运行态监控盲洞，再从 vendor/dsh 深挖出的底层测试/护栏/事后复盘资产中做严格减法与竞品比选，沉淀最值得借鉴的 7 件最优武器（含红测证明与明确取舍）
---

# 侦探级 QA 复盘：从本仓真实逃逸模式反推 `vendor/dsh` 最优 7 件武器

> **方法论**：不做“上游有什么就列什么”的清单式搬运，而是先**验尸（查本仓刚逃过 4 道防线的 19 个真 Bug + 2 处现役探针盲洞）**，再用**最高杠杆 × 最低维护成本 × 必能先红后绿**的标准，在 `vendor/dsh`（`dsh-v0.2.2-rc.5`）众多工具里反复掂量、做减法、选出真正“刀刀见血”的最优武器。
> **操作边界**：纯研究，不改任何源码、测试或配置，零接触 `vendor/dsh/`。

---

## 一、先验尸：为什么我们已有的 4 平面体系仍漏掉了 `BUG-445..463`？

回看 `feat/upgrade-dsh-0.2.2` 升级后的四次真实审计修复提交（`18080c3`、`0acee6c`、`42443df`、`c65ac5e`），19 个逃过 `pnpm check`、靠人工/探索式审计才抓出来的真实缺陷，高度集中在**三大逃逸簇**，外加本轮源码复查当场抓获的**两处现役观测盲洞**：

| 逃逸簇 / 盲洞 | 真实案例与占比 | 为什么现有防线全部绿灯放行？ |
|---|---|---|
| **逃逸簇 A：客户端 × DSH 0.2.2 原生壳层接缝漂移** | **`BUG-453..463`（11 / 19，占 58%！）**<br>• `BUG-453`：0.2.2 窄屏 `[inert] role="dialog"` 抽屉失效快捷键守卫、`Alt+Cmd+K` 未展开搜索<br>• `BUG-454`：`settings.general.item` 泄漏 `developer-tools`<br>• `BUG-455`：8 种 DSH 语言包与语义主题变量漂移<br>• `BUG-456/457/458`：原生界面净化、分支隐藏、Hero 居中与 Tab 宽<br>• `BUG-460/461`：Header `contextmenu`/`Shift+F10` 绕过 + Automations `+New` 路由错位 | **核心缺口**：`tests/client/` 只跑单槽 `SlotTestRuntime` + 手写假契约 `dsh-client-contract-harness.ts`，**从未在 jsdom 中把本仓真实构建产物 `lib/client/index.js` 与 `dsh-web-app` 真实构建产物（`ui-layout`/`ui-sidebar`/`ui-settings-general`/`ui-context-menu`/`ui-schedule`/`ui-locale`/`ui-shortcuts`）真组装运行**；而 Chrome `cdp:journeys` 覆盖面远小于 DOM 交互矩阵。 |
| **逃逸簇 B：上游 0.2.2 宿主运行时策略与默认护栏漂移** | **`BUG-445..449`（5 / 19）**<br>• `BUG-445`：0.2.2 暂停日程（`active: false`）引发 routine 重复与轮转孤儿<br>• `BUG-446`：`model.select()` 后 `reasoningEffort` 自锁<br>• `BUG-447`：`/permission` 泄漏<br>• `BUG-448/449`：SDK eval 隔离、SSRF IPv6 前缀 | **核心缺口**：`RealCabinetHarness` 手工拼装了部分宿主服务，却**漏挂了 `dsh-base` 生产默认开启的 3 个关键护栏插件**（`session-checkpoint-policy`、`tool-call-timeout-policy`、`repeat-tool-reminder`），导致测试宿主与真实 `dsh web` 运行态存在结构性偏差。 |
| **逃逸簇 C：多席 / 专事有状态收敛与中途打断** | **`BUG-450..452`（3 / 19）**<br>• `BUG-450`：已回落 idle 的专事仍挂在「办理中」<br>• `BUG-451`：错戳派单劫持旧专事的交付物目录<br>• `BUG-452`：已关/作废交付包与脏行残留 `pendingItems` | **核心缺口**：多轮转录仅覆盖 1 条“全程顺利”的 `open-matter-ask-sealed`，缺少上游 `contract-regressions.spec.ts` 式的**工具执行中取消（abort）+ `post-execute` 残留上下文 + 线级中途断流（`partial_disconnect`/`malformed_event`）**破坏性矩阵。 |
| **现役观测盲洞 1（源码实证）：启动期日志黑洞** | [`tools/dev/dev-tab-diag/index.js:126-130`](../../../tools/dev/dev-tab-diag/index.js) 依赖 `inject = ['connection']` 较晚激活，只调了 `ctx.logger.exporter(exporter)`，**从未回放 `ctx.logger.buffer`**！ | 对比 [`vendor/dsh/apps/cli/tests/profiles/web/tests/web-failure-matrix.expected.e2e.ts:52`](../../../vendor/dsh/apps/cli/tests/profiles/web/tests/web-failure-matrix.expected.e2e.ts) 的 `ctx.logger.buffer.forEach(report)`：凡在 `connection` 就绪之前打出的早期 `WARN/ERROR`（含配置/插件/预设加载警告），`dev-blackbox.jsonl` 与 `/api/dev-diag/snapshot` **一条都收不到**；且 `<DSH_HOME>/logs/startup-*.log` 也没被 `dev:probe` 读取。 |
| **现役观测盲洞 2（源码实证）：浏览器静默降级盲区** | [`probes/cdp/frozen-journeys-core.mjs:815`](../../../probes/cdp/frozen-journeys-core.mjs) 只把 `Runtime.consoleAPICalled` 且 `type === 'error'` 记为问题，**完全放过 `type === 'warning'`**！ | 对比 [`vendor/dsh/apps/web/tests/scaffold.ts:1789-1812`](../../../vendor/dsh/apps/web/tests/scaffold.ts)：DSH 产品态对可选插件失败只打 `web boot: warning`，对 WS 丢帧会自愈打 `gap repair` / `discontinuous`——我们的 CDP 旅程现在会把这两类真实故障当成**绿灯**！ |

---

## 二、反复掂量后的「最优 7 件 DSH 原生武器」（按实战杠杆排序）

相比首轮 12 项罗列，这里把重叠项合并、把低 ROI 项砍掉，只保留 **7 件真正能系统性消灭上述逃逸簇、且与本仓四平面完美正交的尖刀武器**。每一件都明确给出：**上游真源 → 它比替代方案强在哪 → 它能当场打红什么回归（Prove-it-Red）→ 最小落地形态**。

---

### 武器 1（最高杠杆 · 直击 58% 逃逸缺陷）：Built Classic-Script 全客户端 jsdom 组装测试
- **上游真源**：
  - [`vendor/dsh/apps/web/tests/assembled-boot.ts`](../../../vendor/dsh/apps/web/tests/assembled-boot.ts)（加载真实构建产物 `lib/client.js` 经 `AppWebEntry` + `orderByModuleGraph` + `bootInjections` 在 jsdom 启动）
  - [`vendor/dsh/apps/web/tests/assembled-remote.ts`](../../../vendor/dsh/apps/web/tests/assembled-remote.ts) + `@deepseek-ai/dsh-remote-mock` + `@deepseek-ai/dsh-client-test-runtime/src/assembly/remote-default-responses.ts`
- **侦探级取舍（为什么选它胜过仅用源码版 `TestClient`）**：
  - 首轮调研只看到了 `dsh-client-test-runtime/src/assembly`（源码态 `TestClient`），二轮深挖才发现上游还有一个更贴合本仓形态的杀手锏——**`assembled-boot.ts` 产物态组装**！
  - 本仓的客户端交付物本身就是 classic-script 包 `packages/dsh-smart-assistant/lib/client/index.js`（`window.__ModuleLoader__.load(...)`），且 `bash tools/dev/prepare.sh` 已经把 `vendor/dsh` 全部 `@deepseek-ai/dsh-client-*` 的 `lib/client.js` 构建就绪。
  - 直接用 `AppWebEntry` + `ModuleLoader` + `RemoteMock` 在 jsdom 里把 **`dsh-base` + `dsh-web-app` + `dsh-smart-assistant` 的真实构建产物** 一起跑起来，只需 ~2 秒、零 Chrome，即可同时拿到：
    1. 真实 `dsh-web-app` DOM 结构（`[inert] role="dialog"` 窄屏抽屉、真实 `settings.general.item`、真实 `ui-context-menu`、真实 `ui-schedule` Automations 页、全部 8 套 DSH locale 词典）；
    2. 真实 classic-script `external` 解析、`orderByModuleGraph` 依赖序与 `bootInjections` 校验；
    3. 强制 `allowInactiveEntries: false`（任一插件停在 pending/failed 即红）+ `RemoteMock.assertNoUnmatched()`（前端多发或改名任何未声明 Remote 调用即红）；
    4. 无需维护越来越臃肿的手写假契约 [dsh-client-contract-harness.ts](../../../tests/client/helpers/dsh-client-contract-harness.ts)。
- **Prove-it-Red（它能直接拦住的真实回归）**：
  - 模拟 `BUG-453`（窄屏抽屉 `[inert]`）、`BUG-454`（`developer-tools` 泄漏）、`BUG-455`（8 语言切换）、`BUG-460/461`（Header 右键菜单与 Automations `+New`），全部在 `pnpm test:spec` 秒级标红，不再等到人工开 Chrome 走查！
- **最小落地形态**：在 `tests/client/` 新增 1 份 `assembled-web-boot.spec.ts`（复刻 `assembled-boot.ts` 约 120 行精简骨架 + 追加本仓 `lib/client/index.js`），与现有单槽 `SlotTestRuntime` 分工（单槽测局部交互，assembled-boot 守全客户端 Rung 4）。

---

### 武器 2（最低成本最高 ROI · 当场堵住 2 个真实观测黑洞）：四位一体「静默退化与启动崩盘」侦测网
把上游 4 个零重依赖的原生诊断机制串成一条闭环，彻底消除“坏了但绿灯/找不到原因”：

1. **浏览器侧 `watchConsole` 4 模式警告绊线**（借 [`vendor/dsh/apps/web/tests/scaffold.ts:1789-1812`](../../../vendor/dsh/apps/web/tests/scaffold.ts)）：
   - 在 `frozen-journeys-core.mjs` 与 `webui-ux-walk.mjs` 同时监听 `Runtime.consoleAPICalled` 的 `warning`；凡匹配 `/connection lost|gap repair|discontinuous|web boot: warning/i` 直接判 FAIL；仅在主动 `Page.reload()` 窗口用 `acknowledgeReloadConnectionLoss` 精准豁免 `connection lost`（绝不豁免 `gap repair` / `web boot: warning`）。
2. **宿主侧 `ctx.logger.buffer` 启动窗回放**（借 [`vendor/dsh/apps/cli/tests/profiles/web/tests/web-failure-matrix.expected.e2e.ts:52`](../../../vendor/dsh/apps/cli/tests/profiles/web/tests/web-failure-matrix.expected.e2e.ts)）：
   - 在 `tools/dev/dev-tab-diag/index.js` 与 `src/host/observability.ts` 注册 `ctx.logger.exporter(...)` **前**，先同步遍历 `ctx.logger.buffer` 回放早期 `WARN`/`ERROR`（同步修正两处仍把 0.2.2 `WARN` 写成 `WARN(2)` 的过时注释，真实值是 `ERROR=0, WARN=1, INFO=2, DEBUG=3`）。
3. **启动崩盘报告 + 实时 Fiber 清单接入 `dev:probe` / `webui-preflight`**（借 [`vendor/dsh/apps/cli/src/startup-diagnostics.ts`](../../../vendor/dsh/apps/cli/src/startup-diagnostics.ts) + [`@deepseek-ai/dsh-host-plugin-inventory`](../../../vendor/dsh/packages/host/plugin-inventory/README.md)）：
   - `dev-probe-core.mjs` 自动扫描并脱敏汇总 `<DSH_HOME>/logs/startup-*.log` 最新 1–3 份报告；
   - `dev:probe` 与 `webui-preflight.mjs` 复用已有 cookie 鉴权直接调 `POST /api/pluginInventory/list`，直读宿主真实 `entries[].phase`（`active`/`pending`/`failed` + 启动报错）以及三档预设 `agentPresets` 展开健康度——从“猜 JS 文本正则”升级为“读 Cordis Loader 唯一真源”。
4. **开发态三件套补全**：在 [`tools/dev/overlays/debug.overlay.yml`](../../../tools/dev/overlays/debug.overlay.yml) 追加 `@deepseek-ai/dsh-experimental-client-ui-stats`（3 行配置，纯 dev 态，绝不进生产 `cordis.patch.yml`），立刻在 Web 顶栏看到每轮/每步 TTFT、缓存命中率、Context delta、Compaction/Retry/Prune 全量时间线。

- **Prove-it-Red**：故意在 dev/CDP 测试中让一个可选插件缺少 `inject`（触发 `web boot: warning`）或早期启动打一条 `warn` → `cdp:journeys` 立刻变红、`dev-blackbox.jsonl` 立刻抓到早期 `warn`、`pluginInventory/list` 立刻标出 `phase: "pending"` 及缺失服务名。

---

### 武器 3（直击逃逸簇 B & C · 消除测试宿主与生产宿主的结构偏差）：接入 `dsh-base` 三大原生运行时护栏 + `contract-regressions` 中途打断契约
本轮深挖 [`vendor/dsh/packages/bundle/base/cordis.patch.yml:418-459`](../../../vendor/dsh/packages/bundle/base/cordis.patch.yml) 发现，生产 `dsh-base` 默认启用了 3 个深度介入工具调用与会话落盘的护栏，而本仓目前**测试没挂、工具没声明、诊断没识别**：

1. **`@deepseek-ai/dsh-tool-call-timeout-policy`**（`base` L418）：
   - 读每个工具 `ToolDefinition.timeoutMs`，自动挂载合作式 `deadline(exec.signal, timeoutMs, 'TOOL_TIMEOUT')`，超时并待取消收敛后返回结构化 `TOOL_TIMEOUT`；
   - **现状风险**：`cabinet_ask`、`cabinet_open_matter`、`cabinet_verify_*` 等本仓工具**全未声明 `timeoutMs`**，同步请托若卡死只能靠外层硬超时。
   - **借鉴**：为阻塞型 cabinet 工具评估声明合理 `timeoutMs` 并在 `RealCabinetHarness` 挂载 `timeout-policy` 验证 `exec.signal` 合作取消不留脏 `dispatches.json`。
2. **`@deepseek-ai/dsh-repeat-tool-reminder`**（`base` L458）：
   - 挂在 `tools/post-execute`（**连被 `pre-execute` 拒绝的调用也计数！**），连续 3/5/8 次相同 `(toolName, canonicalArgs)` 即自动注入 `source: { kind: 'repeat-tool-reminder', form: 'notice', summary: '<tool> × <count>' }`；
   - **黄金侦测价值**：在 `probes/diagnose/diagnose-core.mjs` 新增一条 **第 14 类原生异味检测**——直接扫描会话日志里是否出现 `source.kind === 'repeat-tool-reminder'`！这等价于 DSH 免费替我们抓出“某席位撞墙死循环（如反复撞 IFC 拦截或只读拒绝）”，零误报、零成本！
3. **`@deepseek-ai/dsh-session-checkpoint-policy`**（`base` L430）+ **`contract-regressions.spec.ts` 中途取消契约**（[`vendor/dsh/packages/core/agent-loop/tests/contract-regressions.spec.ts:84-120`](../../../vendor/dsh/packages/core/agent-loop/tests/contract-regressions.spec.ts)）：
   - `session-checkpoint-policy` 在 `llm/stream` 前、顶层 `tools/execute` 前与 `agent/pre-step` 执行 fail-closed 持久化 flush，取消时返回 `ABORTED_BEFORE_DISPATCH`；
   - 借鉴 `contract-regressions.spec.ts` 的「工具执行中途 `agent.cancel({ kind: 'user' })` + `tools/post-execute` 返回 `additionalContexts`」模式，补进 `tests/host/coordinator-failure-matrix.spec.ts`，证明 `cabinet_open_matter` / `cabinet_ask` 中途被取消或 `ABORTED_BEFORE_DISPATCH` 时，不会留下幽灵「办理中」专事（`BUG-450`）或错属交付物（`BUG-451`）。

- **Prove-it-Red**：工具体中途取消或 `sessionPersistence.flush` 拒绝 → `matters.json` / `dispatches.json` 若残余脏态立刻标红；重复 3 次撞 IFC 拦截 → `diagnose-core` 立刻报出 `repeat-tool-reminder` 死循环异味。

---

### 武器 4（防“绿灯回放坏产品” · 直接吸取 DSH Postmortem 0002 血泪教训）：反金样投毒 + 无副作用 Config Schema 投影 + 兼容性验收
读完 [`vendor/dsh/docs/postmortem/0002-js-expression-disabled-filesystem-tools.md`](../../../vendor/dsh/docs/postmortem/0002-js-expression-disabled-filesystem-tools.md)，DSH 自己曾栽过一个极其隐蔽的跟头：配置里的 `disabled: !!js` 悄悄禁用了工具，随后 `DSH_SNAPSHOT=refresh` 把 `UNKNOWN_TOOL` 写进了金样，**全套测试绿灯通过，证明的却是“确定性地复现了一个坏产品”**！

由此直接提炼出 3 条极轻但致命精准的防线：
1. **金样反投毒守卫**（借 Postmortem 0002 + `dsh-session-snapshot`）：
   - 在 `tests/host/scenario-transcript.spec.ts` 的 `replay` 与 `refresh` 两条路径上，强制机械拦截 `UNKNOWN_TOOL`（以及未显式声明允许的 `isError: true` 工具结果），**绝不允许把坏工具调用 refresh 进提交金样**；
   - 顺手引入 `dsh-session-snapshot` 的 `captureExpectedWorkspaceSnapshot`（独立目录树 oracle）+ `reconcileCatalogCreationTimes` + `assertSessionFixtureVersion`，让多轮场景同时锁死「会话日志 + 磁盘目录树」两面。
2. **`--dump-config-schema`（`generateConfigSchema`）无副作用 Schema 投影自检**（借 [`vendor/dsh/apps/cli/tests/dump-config-schema.expected.e2e.ts`](../../../vendor/dsh/apps/cli/tests/dump-config-schema.expected.e2e.ts)）：
   - 在不触发 `apply()` 的前提下，检验 `cabinet-host` / `cabinet-roster` 的 Schemastery `Config` 能无 `x-cordis` 警告投影为标准 JSON Schema 2020-12，确保永远兼容 DSH 设置页与 `config-editor`。
3. **Cordis YAML `!!js` 边界 + `engines.dsh` 准入负例**（借 `verify-cordis-config.ts` 与 [`vendor/dsh/apps/cli/tests/plugin-compatibility.expected.e2e.ts`](../../../vendor/dsh/apps/cli/tests/plugin-compatibility.expected.e2e.ts)）：
   - 机械禁止 `cordis.patch.yml` / `headless.patch.yml` 在 `config` / `disabled` 之外的字段误用 `!!js`；并在发版验收里验证当 `engines.dsh` 不匹配时宿主干净拒装不污染 profile。

- **Prove-it-Red**：故意在场景金样塞入一条 `UNKNOWN_TOOL` 或把 `cabinet-host` Config 改成不可投影的自定义函数 → 立刻红灯阻断，永不带病刷新。

---

### 武器 5（零重依赖补齐真实运维/交互边界）：把上游 5 个精选浏览器与传输测试模式移植到现有 CDP / Vitest（**不引入 Playwright**）
掂量之后，**明确拒绝为这几项引入 Playwright 整套重依赖**——因为这 5 个模式的精髓全部可以零重依赖移植到本仓现有的 `probes/cdp/` + `tests/host/`：

1. **键盘焦点环裁切检测 `ringCutBy`**（借 [`vendor/dsh/apps/web/tests/focus-rings.e2e.ts:59-95`](../../../vendor/dsh/apps/web/tests/focus-rings.e2e.ts)）：
   - 仅 ~20 行纯浏览器 DOM 代码，直接并入 `probes/cdp/geometry-invariants.mjs` 第 9 项不变量：沿父链扫描所有 `overflow !== 'visible'` 祖先，检测键盘聚焦态（`:focus-visible`）的 `outlineWidth + outlineOffset` 是否被 Cabinet 卡片/抽屉裁切！
2. **反向代理子路径前缀夹具 `startPrefixProxy`**（借 [`vendor/dsh/apps/web/tests/prefix-proxy.ts`](../../../vendor/dsh/apps/web/tests/prefix-proxy.ts)）：
   - 纯 `node:http` + `node:net`（138 行零外部包），把本地服务挂到 `/dsh/` 前缀下（自动重写 `Set-Cookie` `Path=/` 并透传 WebSocket Upgrade），一针见血验证所有 `api/cabinet.*` 路由、cookie 与静态资源在非根路径反代下不 404。
3. **WebSocket 闪断重连保状态 + 同端口宿主重启**（借 [`connection-recovery.e2e.ts`](../../../vendor/dsh/apps/web/tests/connection-recovery.e2e.ts) & [`server-restart.e2e.ts`](../../../vendor/dsh/apps/web/tests/server-restart.e2e.ts)）：
   - 在 `RemoteMock`（`mock.streams.fail` + 重连）或代理层强制断开 `/api/remote.mux`，证明不刷新整页、不丢未发草稿、Cabinet 轮询与 Matter 状态不撕裂；并在子进程级补一条 `SIGTERM` 同端口重启后前端与 `matters.json` 续接。
4. **固定推进时钟 `pinBrowserClock` / `pinHostClock`**（借 [`apps/web/tests/README.md`](../../../vendor/dsh/apps/web/tests/README.md)）：
   - 用固定起点日期 + 真实流逝偏移锚定浏览器 `Date`（不动原生 `setTimeout`），彻底消除 `webui-frozen-journeys.mjs` 与 `walk:dirty` 种子时间跨日/跨月后的相对时间文案抖动。
5. **扩充 `dsh-llm-mock-server` 多席线级混沌矩阵**（借 [`@deepseek-ai/dsh-llm-mock-server`](../../../vendor/dsh/packages/test-support/llm-mock-server/README.md)）：
   - 把 `real-loop-replay-and-chaos.spec.ts` 从仅 3 种故障扩充到 `partial_disconnect`、`partial_eof`、`malformed_event`、`context_overflow`、`wrong_content_type` + 固定 `--seed` 的 `random` 混沌流，专门压测 Lobby → Matter → 封密席位跨会话派单中途断流后的幂等与磁盘洁净。

---

### 武器 6（把高频人工审计左移到毫秒级 `pnpm verify`）：4 条 TS AST 静态守卫（**并入现有门禁，不增门禁编号**）
严格遵守 `docs/policy.md`“16 条精兵门禁不膨胀”原则，精选 4 条**必须用 TypeScript AST（正则一定会漏）**、且精准对应本仓高发缺陷的规则并入现有门禁文件：

| AST 规则（上游真源） | 堵什么真漏洞 | 并入本仓既有门禁 |
|---|---|---|
| **1. `SlotMap` 跨仓键名核验**（借 `scripts/slot-walk.ts`） | 解析本仓所有 `slots.register(...)` 目标键，直接对照 `vendor/dsh` 真实 `declare module '@deepseek-ai/dsh-client-ui-slots'` 的 `SlotMap`——升 DSH pin 时槽位一改名，**编译前毫秒级立刻爆红**，绝不静默白屏 | `checks/gates/composition.mjs`（Gate 8） |
| **2. 前端硬编码文案 AST 扫描**（借 `scripts/verify-client-ui-i18n.ts`） | 用 TS AST 查 `src/client/`（豁免 `chrome/i18n.ts` 与 `locale/`）JSX 文本节点与 `aria-label`/`title`/`placeholder`/`*Label/*Title/*Tooltip` 属性中的未本地化自然语言字面量——直接根治 `BUG-455` 类双语泄漏 | `checks/gates/architecture-boundary.mjs`（Gate 4）或 `ux-invariants-contracts.spec.ts` |
| **3. 浏览器文档相对路径 AST 门禁**（借 `scripts/verify-client-route-resolution.ts`） | 4 条精确 AST 规则（`request-target` / `location-base` / `host-route-key` / `reference-producer`），机械锁死目前 `src/client/api.ts` 已保持的文档相对路径 `api/cabinet.*`，防止未来 PR 误写 `/api/cabinet...` 或 `location.origin` | `checks/gates/architecture-boundary.mjs`（Gate 4） |
| **4. 禁裸 `undici` dispatcher + 禁顶层 `await`**（借 `verify-no-bare-dispatcher.ts` + `verify-no-top-level-await.ts`） | 防止本仓 SSRF/Layer-2 网络路径误建 `new Agent()` 静默绕过 `@deepseek-ai/dsh-http-proxy`（上游 `web-fetch-http` 亲踩过的坑）；并守卫双包可导入源码零 top-level `await` | `safety-isolation.mjs` + `self-containment.mjs` |

---

### 武器 7（长期侦探基建 · 低频但每次排障省数小时）：持久化 Schema 漂移锁 + 可读事故导出 + Flake 8 类归因法
1. **轻量持久化 Schema 漂移锁**（借 [`vendor/dsh/scripts/persistence-changes.ts`](../../../vendor/dsh/scripts/persistence-changes.ts) 思想，不搬 935 行重脚本）：
   - 针对 `cabinet-core` 的 6 份用户跨版本落盘文件（`cabinet.yaml`、`matters.json`、`dispatches.json`、`routines.json`、`memory-proposals.json`、`growth-proposals.json`），在 `tests/core/` 用极轻的黄金 JSON Schema 快照锁住结构；凡出现字段删除、必填收紧或枚举破坏性变更，必须显式走迁移/版本升级评审。
2. **事故与 Eval 错题一键转可读 Markdown**（借 `@deepseek-ai/dsh-session-log-export` 纯函数 `formatSessionMarkdown(events, sourcePath?)`）：
   - 无 IO、零副作用，直接接入 `pnpm diagnose` 与 `checks/eval/` 失败用例输出，生成折叠工具细节、去掉注入噪声的干净 Markdown，极大加速“人工读 Trace（Error-Analysis-First）”与 `BUG-NNN` 证据粘贴。
3. **Vitest Worker 崩退归因 + 环境变量来源层诊断**（借 `scripts/coverage-fork-diagnostics.ts` 的 `DiagnosticForkWorker` + `@deepseek-ai/dsh-launch-environment` 的 `launchEnvironmentOf(ctx)`）：
   - CI worker 异常退出时精准打出 `{ pid, workerId, files, exitCode, signalCode }`；`/cabinet-diagnostics` 输出 `DEEPSEEK_BASE_URL` / 代理变量的来源层（inherited shell vs cwd `.env` vs `$DSH_HOME/.env`，零密钥泄露）。
4. **吸收上游两大侦探纪律**：
   - **Postmortem 0003 & 0004 反欺骗律**：① 永远不得把“进程超时被杀”当成“fail-fast 非零退出”证据；② 探针/异味分类器绝不靠宽泛子串裸匹配，必须绑定退出码/结构字段与精确排除行（对照复审 `diagnose-core.mjs` 与 `dev-probe-core.mjs`）；
   - **`ci-flake-diagnosis.md` 8 类 Flake 分类法 + 5 级最小复现拓扑梯** + `removeFixtureSafely`（Windows junction 清理与句柄释放重试），作为本仓处理偶发失败的标准侦探规程。

---

## 三、刻意做减法：同类方案比选与明确砍掉的项

真正的 QA 专家不仅要说“加什么”，更要敢说**“不加什么、为什么砍”**：

| 对比维度 | 胜出最优解 | 被砍掉 / 降级的选项与原因 |
|---|---|---|
| **客户端全组装验证** | **产物态 `assembled-boot.ts`（`AppWebEntry` + `lib/client/index.js` + `RemoteMock`）** | 砍掉“同时维护源码态 `TestClient` + 产物态 `assembled-boot` 两套全客户端框架”；保留单槽 `SlotTestRuntime` 做局部单测，全客户端组装只建这一条直测发布产物 `lib/client/index.js` 的最高保真路径。 |
| **浏览器 E2E 驱动** | **保留现有零依赖 `probes/cdp/cdp-driver.mjs`，只移植上游 5 个测试模式** | 砍掉引入 Playwright（省去浏览器二进制管理、避免与硬规则 8 冲突、保持 `pnpm start` 预检极轻）。 |
| **宿主单工具测试 helper** | **保留现有 35 行 `tests/host/helpers/execute-tool.ts`** | 不强行全量迁移到 `@deepseek-ai/dsh-tool-testkit`（性价比低；仅在需要新建测试占位工具时按需用 `defineContentToolFixture`）。 |
| **会话可观测与外部遥测** | **本地黑匣子 + `pluginInventory/list` + `client-ui-stats`（dev overlay）+ `ctx.inspector`（可选）** | 严禁接入 `@deepseek-ai/dsh-otel` / `dsh-session-telemetry-otel` / `product-telemetry-otel`（违背桌面隐私优先与 `cabinet-sealed` 封密定位）；严禁把任何 `experimental-*` 写进生产 `cordis.patch.yml`（Gate 8）。 |
| **覆盖率 / 重试 / 压测** | **保持 `docs/testing.md` §八现有立场** | 明确不借上游 per-file 100% 行覆盖硬门、不借 e2e `retry: 2`、不借 `dsh-loader-smoke`、不借 `benchmarks/` cgroup 压测与 `vitest.web-stress`。 |
| **上游兼容风险盯防（非工具，但必入升级清单）** | **盯紧 `appendPluginRecord`（`plugin:cabinet/*`）** | 上游 `verify-plugin-record-callers.ts` 明确把 `plugin:*` 记录定性为格式迁移中 best-effort 保留的实验性记录；升级 DSH 格式大版本时必须持续回归 `observability.spec.ts` 与 `diagnose-core.mjs`。 |

---

## 四、如果现在只允许分三步落地，最优执行顺序（供拍板）

1. **第 1 刀（~0.5 天 · 立即止血 2 个现役盲洞 + 补齐观测）**：
   - **武器 2 全套**（CDP `watchConsole` 4 模式警告绊线 + `dev-tab-diag`/`observability` `ctx.logger.buffer` 启动窗回放 + `dev:probe` 读 `startup-*.log` 与 `pluginInventory/list` + `debug.overlay.yml` 挂 `client-ui-stats`）
   - ＋ **武器 4 轻量项**（`scenario-transcript` 拒收 `UNKNOWN_TOOL` + `--dump-config-schema` 自检）
   - ＋ **武器 3 零成本项**（`diagnose-core.mjs` 识别 `repeat-tool-reminder` 死循环异味）。
2. **第 2 刀（~1–1.5 天 · 彻底终结 58% 客户端逃逸簇）**：
   - **武器 1**（`tests/client/assembled-web-boot.spec.ts`：用真实构建产物 `lib/client/index.js` + `dsh-web-app` + `RemoteMock` 跑通 jsdom 全客户端组装）
   - ＋ **武器 6 中最痛的 2 条 AST 守卫**（`SlotMap` 跨仓核验 + `verify-client-route-resolution` / `client-ui-i18n`）。
3. **第 3 刀（~1–2 天 · 打牢多席韧性与运维边界）**：
   - **武器 3 余项**（`RealCabinetHarness` 挂载 `session-checkpoint-policy` / `timeout-policy` / `repeat-tool-reminder` + 工具 `timeoutMs` + 中途 abort 契约矩阵）
   - ＋ **武器 5**（`ringCutBy` 入 `geometry-invariants.mjs`、`prefix-proxy` 反代路径验证、WS 闪断重连、固定推进时钟、`llm-mock-server` 多席混沌矩阵）
   - ＋ **武器 7**（6 份持久化文件 Schema 锁、`formatSessionMarkdown` 接入诊断/Eval、`DiagnosticForkWorker`）。
