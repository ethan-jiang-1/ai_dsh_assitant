---
topic: vendor/dsh（0.2.1-rc.5）原生测试、回放、故障注入、快照、SDK 与观测能力全盘点
intent: 摸清钉住的 vendor/dsh 中可直接合法复用的公开发布包与内部测试模式，实现“零修改 vendor/dsh、最大化 Leverage DSH 原生底座”
---

# `vendor/dsh`（`0.2.1-rc.5`）原生测试、回放与评测基础设施盘点

> 铁律前提：严禁修改 `vendor/dsh/` 内任何文件（Gate 5 机械阻断）。
> 关键工作区事实：`pnpm-workspace.yaml` 已包含 `vendor/dsh/packages/*/*`、`vendor/dsh/apps/cli` 与 `vendor/dsh/apps/web`；`tsconfig.tsx.json` 与 `vitest.config.ts` **已自动映射全部 `@deepseek-ai/dsh-*` 工作区包**。为使 `tsc -p tsconfig.test.json` 同样识别测试专用包，只需在根/测试侧 `devDependencies` 中声明 `workspace:*`（绝不写入 `packages/dsh-smart-assistant` 的 `dependencies`/`peerDependencies`，也绝不进入 `packages/cabinet-core`）。

---

## 一、`vendor/dsh/docs/testing.md` 提炼出的 DSH 原生测试哲学

DSH 上游经过长期打磨，已形成与 `RE-01..RE-04` 高度同构的测试原则：
1. **Prefer the real implementation over a mock**：只 Mock 昂贵或非确定性边界（LLM adapter、网络、时钟），下游 `AgentLoop`、`SessionStore`、`ToolRuntime`、JSONL 持久化全部跑真实实现；
2. **Verify the world, not the self-report**：端到端断言必须外部重读文件与世界状态，并断言未涉文件字节不变（对应 `RE-04` `Rc = 1, Mb = 0`）；
3. **Test the real entry path**：产品级插件必须经过真实组合加载（`Loader` / `dsh-app-boot`）与裸 Node 构建产物（`lib/`）验证；
4. **Keyless Recorded-Session Snapshots（`DSH_SNAPSHOT=replay|record|refresh`）**：用录制会话驱动无 Key 确定性回放，并独立比对 `workspace.expected/` 完整文件树；
5. **The with-key policy**：无 Key 测试只证明管道连通，关键模型行为仍须由可自跳过（self-skip）的真 Key 测试实证。

---

## 二、7 个公开发布的 `@deepseek-ai/dsh-*` 测试支撑包（`vendor/dsh/packages/test-support/`）

全部声明 `publishConfig.access: public`，可直接用于本仓 Plane 2 / Plane 3 / Plane 4：

| 包名 | 源码路径 | 核心导出符号 | 在本仓的精准用途 |
|---|---|---|---|
| **`@deepseek-ai/dsh-agent-loop-testkit`** | `vendor/dsh/packages/test-support/agent-loop-testkit/src/index.ts` | `mountAgentLoopTestDependencies`、`mountAgentLoopTestHarness`、`createInboxStub`、`provideWorkingDirectoryFixture` | 在真实 `Context` 上一键挂起真实 `LlmRuntime`、`SessionStore`、`SessionProjectionRegistry`、`SystemPrompt`、`ToolRuntime`、`AgentRegistry` 与生产版 `AgentLoop`，彻底淘汰手搓 `FakeAgent`。 |
| **`@deepseek-ai/dsh-llm-replay`** | `vendor/dsh/packages/test-support/llm-replay/src/index.ts` | 插件 `llm-replay`；命令式 `installLlmReplay(ctx, config)` → `ReplayHandle`（`dispose` / **`assertConsumed()`**）、`parseSessionLog`、`deriveReplayScript`、`loadReplayScript`、`loadSessionScripts`；支持 `childFiles`、`{{fromRequest:<regex>}}`、`{{session:<N>}}`、`chunks \| throw \| hang` | 零 API 费的确定性多轮/多席/子代理回放引擎！支持父子代理剧本绑定、动态提取请求参数、挂起/抛错注入，且 `assertConsumed()` 机械阻断脚本未走完的假绿。 |
| **`@deepseek-ai/dsh-llm-mock-server`** | `vendor/dsh/packages/test-support/llm-mock-server/src/index.ts` | `startMockLlmServer(options)` → `{ baseURL, port, randomSeed, requests, close }`、`MOCK_LLM_BEHAVIORS`（**24 种行为**） | 本地 HTTP/SSE Messages API 故障注入器（`port: 0`）：覆盖 `429 rate_limit`、`stream_disconnect`、`partial_eof`、`partial_disconnect`、`stall`、`context_overflow`、`malformed_json`、`wrong_content_type` 及可设种子的随机故障，并完整记录线缆请求。 |
| **`@deepseek-ai/dsh-session-snapshot`** | `vendor/dsh/packages/test-support/session-snapshot/src/index.ts` | `captureWorkspaceSnapshot`、`captureExpectedWorkspaceSnapshot`、`normalizeSessionLog`、`normalizeSessionSnapshots`、`scrubSystemPrompts`、`scrubToolSchemas`、`formatSystemPromptSnapshot`、`formatToolSchemasSnapshot`、`materializeProfilePatch`、`latestPersistedSessionPaths` | ① 对 `<cabinetHome>/` 与 `<deskDir>/` 做文本/二进制/符号链接/空目录全量树快照，直接计算 `RE-04` 防线 ① 的 `Rc` 与 `Rb/Mb`；② 生成并锁定三档 preset / `matter` / `ephemeral` 的模型可见 `systemPrompt` 与 `toolSchemas` 黄金快照（自动化替代手工 `repo-live-probe`）。 |
| **`@deepseek-ai/dsh-loader-smoke`** | `vendor/dsh/packages/test-support/loader-smoke/src/index.ts` & `src/agent-turn.ts` | `runLoaderSmoke`、`runFixtureTurn`、`resolveExampleLaunch`、`LOADER_SMOKE_TEST_TIMEOUT_MS` | 隔离临时目录起真实 `dsh` / `cordis.yml` 子进程（强制隔离 `DSH_HOME`、清代理环境、关 stdin、硬超时 SIGKILL），支持 `src`/`lib` 双模式与单轮 `runFixtureTurn` 驱动。 |
| **`@deepseek-ai/dsh-client-test-runtime`** | `vendor/dsh/packages/test-support/client-runtime/src/index.ts` & `src/assembly/index.ts` | 槽位级 `SlotTestRuntime`（`renderSlot`/`renderRoot`/`flush`）、`TestSessions`、`TestWorkspaces`、`TestRemote`；整包级 `TestClient`、`ClientRoster`、`createClientTest` | 用真实 DSH `SlotRegistry` 与渲染器在 jsdom 中测试 `src/client/` 槽位乃至整包装配态，逐步替代手工伪造的 `ClientContext`。 |
| **`@deepseek-ai/dsh-remote-mock`** | `vendor/dsh/packages/test-support/remote-mock/src/index.ts` | `RemoteMock`、`ok`、`frames`、`openStream`、`streamHandle`、`streamMethod` | 零 Node/React 依赖的 Typert Remote RPC 协议级 Mock，支持 unary 响应、可控实时流与调用审计日志。 |

---

## 三、SDK、CLI 与运行态观测/计量原语（均属公开发布包）

1. **多轮黑盒驱动（Plane 4 Eval Runner 核心引擎）**：
   - **`@deepseek-ai/dsh-sdk-client`**（`vendor/dsh/packages/sdk/client/src/index.ts`）：`DeepSeekHarness` / `HarnessSession` 通过 stdio JSON-RPC 拉起 `dsh --profile <profile>`，支持隔离 `dshHome`、有序 `patches[]`、`cwd`、`provider`/`model`/`reasoningEffort` 覆盖，返回完整 `RunResult { sessionId, finalResponse, events: SessionEvent[], notifications }`（含 `subagent.started` / `subagent.finished`）。
   - **Headless JSON 流与恢复**：`dsh --profile headless --json [--session-id <id>]`（`packages/bundle/headless/src/json-stream.ts`）输出基于持久化会话事件的 NDJSON 提交点流。
   - **配置投影与程序化启动**：`@deepseek-ai/dsh-app-boot`（`boot`、`composeEntries`、`prepareProfilePatches`）与 `@deepseek-ai/dsh/profile-boot`（`runProfile`）。
2. **零影子解析的轨迹、成本、缓存与重试原语**：
   - **`@deepseek-ai/dsh-session`**（`KNOWN_SESSION_EVENT_TYPES` 62 种标准事件，含 `request/header`、`tool/call`、`tool/result`、`approval/*`、`llm/retry*`、`compaction/*`、`plugin:*` 可忽略记录）；
   - **`@deepseek-ai/dsh-session-stats`**（`turns`、`steps`、`llmMs`、`toolMs`、`ttftMs`、`decodeTokens`）；
   - **`@deepseek-ai/dsh-token-meter`**（`ctx.tokenMeter.measure`，按 `inTok`/`outTok`/`cacheRead`/`cacheWrite`/`reasoning` 精确计量）；
   - **`@deepseek-ai/dsh-session-query`**（`readColdSessionLog`、`traceSession` 父子谱系追踪、`filterEvents`）；
   - **`@deepseek-ai/dsh-session-telemetry`**（`SessionTelemetryCoordinator` + 自定义内存 `SessionTelemetrySink` + `session-telemetry/record` 拦截点）；
   - **`@deepseek-ai/dsh-session-log-export`**（整棵会话树与附件一键打包 ZIP，天然充当探索发现的“可复现证据包”）。
3. **Cordis 拦截与守卫扩展点**：
   - `llm/stream`、`agent/pre-step`、`agent/request`、`agent/request-error`；
   - `tools/pre-execute`、`tools/execute`、`tools/post-execute`、`tools/result`（deep-frozen 终态工具结果事件，天然适合确定性轨迹捕获）；
   - `@deepseek-ai/dsh-llm-retry` 支持注入确定性 `RetryInternals`（`random`），避免重试退避抖动；
   - `@deepseek-ai/dsh-repeat-tool-reminder` 与 `@deepseek-ai/dsh-tool-call-timeout-policy` 提供原生循环防死锁与超时取消范式。

---

## 四、可借鉴的 `vendor/dsh` 内部参考脚手架（不直接导入，只借成熟模式）

| 内部参考文件 | 核心实战经验（踩过坑才定型的设计） | 本仓落点 |
|---|---|---|
| `vendor/dsh/apps/web/tests/scaffold.ts` | ① 进程内经 `dsh-app-boot` + `Loader` 挂真实 Web 组合；② 临时 `persistenceRoot` + `port: 0`；③ 回放时显式禁用 `session-title-llm`（防后台异步取标题请求抢占 `llm-replay` 游标！）；④ 启动后挂 `installLlmReplay(ctx, ...)` 保留 `ReplayHandle` 在 teardown 调 `assertConsumed()`。 | 升级 `probes/cdp/` 为零 LLM 费冻结关键旅程底座 |
| `vendor/dsh/apps/web/tests/support.ts` | `pinHostClock()` + `pinBrowserClock(page)`（通过 `addInitScript` Proxy 包装 `Date`，规避浏览器 `page.clock` 定时器溢出 bug）+ 固定视口与时区 `Asia/Shanghai`。 | 消除 CDP 冻结旅程的时间戳与动画波动 |
| `vendor/dsh/snapshots/sdk/sdk.snapshot.ts` & `snapshots/session/headless.snapshot.ts` | `DSH_SNAPSHOT=replay\|record\|refresh` 三态模式；`workspace.expected/` 永不被 record/refresh 自动覆盖，防止“顺手刷绿”把错状态写进金标。 | 设计 `evals/` 与快照刷新护栏 |
| `vendor/dsh/scripts/snapshot-http-fixtures.spec.ts` + `snapshots/session/loopback-fixture-server.mjs` | 通过 `--patch` 注入回环 HTTP 夹具测试外网检索/抓取与错误路径，无须连公网。 | 测试 `cabinet-external` 外网回执与 Prompt Injection 污点隔离 |
| `vendor/dsh/scripts/verify-package-readme-model-experience.ts` | 将「What the model sees / Token effect / KV Cache effect」做成可机检的变更审计。 | 与 `docs/contracts/presets.md` §三 14,000 chars 黄金快照门禁联动 |

---

## 五、边界与合规检查（确保 0 冲突）

1. **Gate 5（`vendor/dsh` 只读）**：全程只读消费 `vendor/dsh/` 导出，零修改其中任何文件；
2. **Gate 1（`cabinet-core` 零 DSH 依赖）**：所有新增 `@deepseek-ai/dsh-*` 依赖仅限根仓库 `package.json`（或测试专用 `devDependencies`），`packages/cabinet-core/` 保持 0 变更；
3. **Gate 6 / Gate 12（分发包自闭性）**：绝不将 `test-support` 或 `sdk-client` 写入 `packages/dsh-smart-assistant/package.json` 的 `dependencies` 或 `peerDependencies`，发布 tarball 零膨胀；
4. **Gate 10（临时文件边界）**：所有测试与评测的隔离 `DSH_HOME`、工作区快照、日志与报告一律落在 `runtime/tmp/` 或 `runtime/reports/`，绝不碰 `~/.dsh` 或 `/tmp/`。
