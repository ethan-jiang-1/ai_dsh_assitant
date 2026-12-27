# 测试、Harness 与 Agent 评测宪法（Testing & Eval Charter）

> 本文件是本仓的**常驻质量宪法与最小可信证据地图**。
> 本仓同时具备双重身份：**Coding Agent 参与维护的 TS/Cordis 插件仓库**，以及**有状态、多席位、带安全隔离红线的生产级 AI Agent 应用**。测试与评测纪律因此覆盖四条正交平面，并始终坚持 **DSH-First、反假绿、减法先行**。

## 接手先看

| 你要确认什么 | 跑什么 |
|---|---|
| 干净 clone 是否就绪 | `pnpm ready`（只读检查 `vendor/dsh` 产物与本包 `lib/`；不碰 `~/.dsh`） |
| 类型是否干净 | `pnpm typecheck`（缺 `lib/*.d.ts` 立刻失败，先 `pnpm build`） |
| 改了哪一面该跑什么 | 下文 §三；完整命令清单见 [`reference/commands.md`](reference/commands.md) |
| 收尾地板 | `pnpm check` |
| 运行态会话排障 | `pnpm diagnose` / `pnpm diagnose --live`（查会话与活态进程，不查 clone 缺件） |

---

## 一、五条质量宪法（不可违背的工程底线）

1. **DSH-First 测试底座律（绝不重复造轮子，也不装外部重型 Eval 包）**
   - 优先复用钉住的 `vendor/dsh/` 公开发布测试与观测原语（`@deepseek-ai/dsh-agent-loop-testkit`、`@deepseek-ai/dsh-llm-replay`、`@deepseek-ai/dsh-llm-mock-server`、`@deepseek-ai/dsh-session-snapshot`、`@deepseek-ai/dsh-session-log-export`、`@deepseek-ai/dsh-sdk-client`、`@deepseek-ai/dsh-host-webserver`、`@deepseek-ai/dsh-client-connection`、`@deepseek-ai/dsh-launch-environment`、`@deepseek-ai/dsh-client-test-runtime`、`@deepseek-ai/dsh-client-modules`、`@deepseek-ai/dsh-remote-mock`、`@deepseek-ai/dsh-repeat-tool-reminder`、`@deepseek-ai/dsh-session-checkpoint-policy`、`@deepseek-ai/dsh-tool-call-timeout-policy`、`@deepseek-ai/dsh-session-stats`、`@deepseek-ai/dsh-token-meter`、`@deepseek-ai/dsh-session-query`、`@deepseek-ai/dsh-session-telemetry`）；`@deepseek-ai/dsh-loader-smoke` 面向 example bin 子进程冒烟，本仓无 bin 故不接入（子进程面由 `release-smoke` 与 `cdp:journeys` 承担，见 §八）。
   - **只 Mock 昂贵或非确定性边界（LLM、外网、时钟），其下游一律走真实实现**：真实 `AgentLoop`、真实 `ToolRuntime`、真实 `SessionStore`、真实 `WebServer` / `ClientConnection` / `ScheduleService`、真实 `SlotRegistry` 与真实构建产物 `lib/`；仅将测试专用 `@deepseek-ai/*` 包写入根 `devDependencies`，绝不污染分发包（含纯核 `src/core`）的 `dependencies`/`peerDependencies`，且绝不改动 `vendor/dsh/`（Gate 5）；`checks/test/preload.ts` 统一清理宿主机代理环境变量并阻断非 `live` 车道误触官方 `/models`，`checks/test/run.ts` 在 Vitest Worker 异常崩退时输出退出码与信号诊断。
   - 严禁引入重型外部 Eval 框架（如 `promptfoo`、`deepeval`、`ragas`、`inspect_ai`）：一方面遵守硬规则 8，另一方面规避其默认缓存、静默自评、宿主机直跑与吞错重试陷阱。
    - **插件按五级台阶交付**（§五）：导出形态守卫 → 行为 spec → 注册生命周期（HMR-safety）→ REAL composition → 组装转录；hand-built `ctx.plugin()` 不算组装证据，function 插件入口禁 `export default`（门禁 2 硬守）。

2. **验证真实世界，拒绝假绿与脆弱指标**
   - **防空跑与吞码**：测试跑器必须核验真实执行用例数 `> 0`，脚本管道强制 `set -o pipefail`，绝不把 `| head`/`| tail` 或 `0` 用例空跑当作 PASS；阻断在 PR 中无故新增 `.skip`/`.only` 或文件级宽抑制注释。
   - **拒绝行覆盖率 KPI 与私域脆 Mock**：行覆盖率仅作未执行底线参考，绝不作为考核或放行依据；验收与契约测试只锁公开行为边界，不绑死私有实现符号。
   - **验证磁盘与世界终态，不信自报与确认页**：后端/工具变更必须独立重读磁盘状态并核验未涉文件未被误改；浏览器 E2E 必须同时核验 DOM 与后端落盘状态（UI 确认页 ≠ 后端持久化）。

3. **四平面正交分工（Tests Enforce Journeys, Agents Verify Goals）**
   - **Plane 1 · 静态门禁、纯核单测与裸 ESM 契约**（`checks/verify/`、`tests/core/`、`tests/composition/`、`tests/checks/`）：PR 硬阻断门，0 LLM，秒级完成。
   - **Plane 2 · 零费真实 DSH 闭环回放、故障注入与真槽位/产物组装层**（`tests/host/`、`tests/client/`）：用 `dsh-agent-loop-testkit` + `dsh-llm-replay`（须调用 `assertConsumed()`）+ `dsh-llm-mock-server`（含 `partial_disconnect`/`partial_eof`/`malformed_event`/固定种子 `random` 混沌）+ `dsh-session-snapshot`（含反 `UNKNOWN_TOOL` 投毒守卫）+ `dsh-base` 3 护栏（`RealCabinetHarness` 默认 `baseGuards: true` 挂载 `repeat-tool-reminder`/`session-checkpoint-policy`/`tool-call-timeout-policy` 并支持 `compression: 'zstd'` `.jsonl.zstd` 冷恢复）+ `dsh-client-test-runtime` + `dsh-client-modules`（`tests/client/assembled-web-boot.spec.ts`：全部启用的上游 built `client.js` + 本仓 `lib/client/index.js` 真壳组装 + 只读表面审计 `slots`/`shortcuts`/`contextMenus`/`theme` + 全 8 国语言遍历 + `/dsh/` `baseURI` + `dispose()`，`web boot: warning === []` + `RemoteMock.assertNoUnmatched()`；`tests/client/slot-runtime-integration.spec.ts` 直跑 built `lib/client/index.js` + `RemoteMock`）驱动真实 DSH 循环、真 HTTP 路由栈与并发 `409` RMW 竞争矩阵（`tests/host/cabinet-routes-real-http.spec.ts`：真实 `WebServer` + `ClientConnection` Cookie 交换 + `ScheduleService` 反射 + `/api/cabinet.{file,seat,matter}` `Promise.all` 竞争）、协调器 Step-K 失败与并发矩阵（`coordinator-failure-matrix.spec.ts`）、基于 `bundlePatchPaths` 的真实上游组合闭集审计（`tests/host/cabinet-composition.spec.ts`）、技能/表单直通真实 `ScheduleService` 与工具 Schema 对账（`skill-and-form-schema-parity.spec.ts`）、三档 + `matter` + `ephemeral` Prompt/Tool 黄金快照（`<= 14,000` chars 预算）与槽位注册，PR / 发版必跑，0 LLM 成本。
   - **Plane 3 · 冻结的确定性浏览器关键旅程与多视口几何不变量**（`probes/cdp/`）：`probes/cdp/frozen-journeys-core.ts` 收编回 `probes/cdp/cdp-driver.ts`（启用 `Network.enable` / `failedRequests` 绊线）；`probes/cdp/webui-preflight.ts` 对 `/api/pluginInventory/list` HTTP 404 fail-loud 且 `probes/cdp/probe-service.ts` 优先 built `lib/bin.js`；[`probes/cdp/webui-frozen-journeys.ts`](../probes/cdp/webui-frozen-journeys.ts)（`pnpm cdp:journeys`）全程经零依赖 [`probes/cdp/prefix-proxy.ts`](../probes/cdp/prefix-proxy.ts) `/dsh/` 子路径反代运行 **J1–J12 全闭环旅程**（基于回放 + 禁标题生成 + `port: 0` + 固定推进时钟 + 4 模式 `console.warn` 静默退化绊线 + 非压缩 JSONL 账本，含 J11 本地 FTS5 试搜/打法库脱敏导出、J12 冷启 RPC 预算、3× `dropWebSockets()` 断流重连与并发双击单飞，同验 UI DOM 与磁盘持久化与会话 JSONL 零 `approval/asked` 原生授权断言；CI 阻塞门）；脏态隔离体检走查 `pnpm walk:dirty`（[`probes/cdp/webui-ux-walk.ts`](../probes/cdp/webui-ux-walk.ts) `--dirty-seed` + [`probes/cdp/geometry-invariants.ts`](../probes/cdp/geometry-invariants.ts) + [`probes/cdp/explore-kit.ts`](../probes/cdp/explore-kit.ts)，支持 `--lang`/`--scheme` 并在 `--dirty-seed` 覆盖英文 `dark` 态走查与跨面板角标一致性、`evaluateWindowDragRegions` 窗口拖拽遮挡、`ringCutBy` 键盘焦点环裁切与 `withPageStyle` 几何负控，全一级屏 + 5 视口；CI 阻塞门与 `pnpm check:ui`）；**严禁**把高成本、低一致率的在线 Browser Agent 或未校准 VLM 截屏自判接入 PR 阻断门。
   - **Plane 4 · Opt-in 真模型行为评测**（[`checks/eval/`](../checks/eval/README.md)，`pnpm eval`；仅在修改 Prompt / 技能 / 预设 / 路由策略或升级底座模型时触发，不阻塞普通代码 PR）：声明式错题集（`checks/eval/cases/*.yaml`，含定制蓝图/精细知识 IFC 第 7 簇 `cabinet_customization`、第 8 簇 `capability_growth`、开启真实压缩栈的第 9 簇 `compaction_and_chaos` 与不相关负控第 10 簇 `unrelated_negative_controls`）+ 确定性 Rubric 预检（`auditEvalCases`）+ 核心路由蜕变等价改写（`--metamorphic` + `MR0` 基线），`suite.yaml` 的 `acceptance` 预注册淘汰线先于运行，输出记录 `seed`、`notTestedCount` 与 `transcriptPath`（每次 trial 的原始 trace 单独落盘），基于 `dsh-sdk-client` + `dsh-session-snapshot` + `dsh-session-stats` + `diagnose-core` 规则核（强制 `replay` 子进程 `assertConsumed()` 消耗断言）与 opt-in `--judge-calibration <json-path>` 离线校准建议报告（[`checks/eval/lib/judge-calibration.ts`](../checks/eval/lib/judge-calibration.ts)，`judge.enabled=true` 被配置审计拒绝，`REJECT_FALLBACK_HUMAN_OR_CODE`，`blockingPrAllowed: false` 绝不阻断 PR）。

4. **生产 Agent 评测四条硬底盘（防尺子自身撒谎）**
   - **先测尺子再测模型**：任何真模型评测管线上岗前必须通过已知答案自检——**空操作（No-op）必判 FAIL、已知参考/回放金解必判 PASS**，物理隔离每条 `(case, trial)` 的独立临时 `DSH_HOME` 与工作区，显式关闭响应缓存，并三重钉死 `model_snapshot_id` + `harness_git_sha` + `eval_dataset_sha`。
   - **有状态副作用四道防线**：① 只读基线快照键路径/文件树差分，拆分正向完成率 `Rc` 与旁表附带损伤 `Rb`/`Mb`（`T = 0` 零写入任务如 L0 闲聊严格要求 `Mb == 0`）；② 过程合规 **Milestone + Minefield DAG**，触犯安全/产品红线（如暴露内部 ID、跳过 `cabinet_calc` 心算、直写受保护记忆文件、越档承诺无权限工具、未批外发机密）一票清零；③ 关键路由入口用等价改写做 **蜕变触发回归**（扣除 `MR0` 固有 flaky）抓参数漂移；④ 穿透重试遮蔽，并报 `first-attempt` 与 `final` 通过率。
   - **并列稳态与个体退化，拒信单跑均分**：关键行为评测强制 `repeat >= 3`，并列汇报无偏 `pass@k`（能力上限）、`pass^k`（连续复现稳态）与**旧对新错单实例条件负翻转（Conditional NFR）**；聚合均分上涨绝不抵消核心红线负翻转。
   - **克制使用 LLM-as-a-Judge**：能下沉代码/快照/事件断言的规则绝不交给评委；仅在主观质量维度离线抽样使用，强制**异家族锁版评委**、**提示词零惩罚倍数**（代价阈值外置代码）、拆报 `TPR/TNR/leniency/Youden J`（跨版本并控 `ΔJ`/`ΔTPR`/`ΔTNR`）并保留 `"Unknown"` 人工逃生口，**永远只放离线/发版前建议队列，绝不作 PR 阻断门**。

5. **减法先行、人工看 Trace 与探索冻结闭环**
   - **Error-Analysis-First**：评测题库从 `20–50` 条真实失败 Trace 冷启动（配合 `pnpm diagnose` 定期人工抽读与错因编码），不空想数百条合成题。
   - **探索建议分诊再冻结（Feature-Exit 独立证伪与里程碑 SBTM 节奏；流程提醒，非硬门）**：每次垂直切片/重要 UX 改动收口前，建议以独立证伪视角安排限时（~15 分钟）跨面证伪与里程碑 SBTM 探索（安全/IFC、路由并发、核验/文件脑、实时 WebUI、脏态运维），发现的异常经「`BUG-NNN` 卡 + 可复现证据包 → 人工分诊 → 当场冻结为台阶 1–2 确定性单测 / 矩阵测试 / `cdp:journeys` / `walk:dirty` 几何或落盘绊线 / Eval 用例」漏斗入仓，不将高误报探索流直通 CI 门禁。
   - **客户端与跨层反循环自证纪律**：禁止同上下文写完实现后用脱离上游契约的手写假 Mock（如绕过 `dsh-client-contract-harness.ts` 散装 `ctx.provide('sessions'|'remote'|'modelDirectories', ...)`）或跳过真实 Schema（如未过真实 `ScheduleService` 的时间字符串）自我证明；跨层接缝必须有真组合静态契约 + 真 `SlotTestRuntime` / 真 Chrome CDP 之一兜底。
   - **换代拆脚手架（Stress-test & Strip）**：每逢底座模型大版本升级，对存量提示词约束与脚手架跑消融核验，删掉已被模型原生吸收的旧拐杖，防止规则腐化。定向非劣效消融只选 `4–6` 条靶标题 + `2` 条不相关负控（涉 `SOUL.md`/技能时须走真绑席位的 `engine: cabinet-host`），按 `--repeat 10`（及以上）+ `--gate-mode non-inferiority` 运行（硬守零核心红线负翻转、零雷区、零地板饱和），主观维度经 `--export-blind-pairs` 导出盲审；`--mode replay` 仅验接线、绝不调 LLM，严禁充当提示词/技能消融证据。

---

### 测试数据边界：dev home 只属于用户，测试只住 `runtime/e2e/`

`runtime/harness-home` 是用户通过 `pnpm start` 打开的持久 dev home，**任何测试 / 探针数据都不得写入它**。所有人工与 Agent 驱动的浏览器 / headless 测试走专用测试世界：

- Web 验收 / 人工点击：`pnpm e2e:ui`（`DSH_HOME=runtime/e2e/home`，与 `pnpm start` 同一套 prepare → setup → preflight）；
- headless 探针：`pnpm e2e:dsh --profile dev-task "<probe>"`（同样落在 `runtime/e2e/home`）；
- 自动化浏览器 E2E：`pnpm cdp:journeys` / `pnpm walk:dirty` 的隔离 home 位于 `runtime/e2e/runs/`，**成功即删、失败保留**（失败输出打印现场路径）；
- 清理：`pnpm e2e:clean` 清整个测试区（先停该区实例），`--runs` 只清自动化现场，`--dry-run` 只列；`runtime/harness-home` 永不受影响。

测试 home 的凭据由入口从 dev home 只读解析后以 0600 副本 stage；不软链、不回写。`ASSISTANT_SESSION_CWD` 只换会话工作目录，**不隔离** `cabinet/` 与 `sessions/`，因此不能当作测试隔离手段。理由与备选见 [E2E 测试世界 Agent Note](../notes/implemented/testing/2026-12-16-e2e-test-world-isolation.md)。

---

## 二、测试分层与车道（`checks/test/run.ts`）

| 目录 / 模式 | Lane | 台阶（§五） | 测什么 | 命令 |
|---|---|---|---|---|
| `tests/core/*.spec.ts` | `spec` | 2 | `src/core` 零依赖纯核（安全边界 FS、混沌解析、名册/6 步轮转、文件脑/冲突冻结、Lite-IFC/Sentinel `ToolPolicy` 合并/离线算术、确定性核验、交付读取与中英高管对抗语料矩阵） | `pnpm test:spec` |
| `tests/host/*.spec.ts` | `spec` | 2 · 3（部分）· 4 · 5 | Cordis 宿主与认证路由集成测试（双防线硬拒、全档位 schema 驱动安全工具矩阵、`tests/host/host-tool-contract-inventory.spec.ts` 7 异步 `timeoutMs` / 3 纯同步工具契约清单、`tests/host/cabinet-routes-real-http.spec.ts` 真实 `WebServer`+`Connection`+`ScheduleService` 与 `/api/cabinet.{file,seat,matter}` 并发 `409` RMW 竞争矩阵、冻结快照、`baseGuards: true` + `.jsonl.zstd` 冷恢复、工具按档挂载与卸载清理、`companion-and-mcp-containment.spec.ts` 伴生 Bundle + MCP 四面围堵 + Day-0 `activePack` 真实 `boot()` 组合、`cabinet_ask` / `cabinet_open_matter`、6 步轮转、DSH 闭环回放、基于 `bundlePatchPaths` 的上游组合闭集审计与诊断核）；prompt / tool-schema / initial-context 金样 | `pnpm test:spec` |
| `tests/client/*.spec.ts` | `spec` | 2 · 3 · 4（产物壳） | 浏览器原生槽位组件（侧栏头像/悬停/轮转/事项语法、`Cabinet` 主面板、两阶段右栏 `SourceLinkedReader` 与 `MarkdownSafe` 对抗语料、4 套参数化 UX 不变量契约 `ux-invariants-contracts.spec.ts`）；`slot-runtime-integration.spec.ts` 基于 built `lib/client/index.js` + `SlotTestRuntime` + `RemoteMock` 的真实挂卸；以及 `tests/client/assembled-web-boot.spec.ts` 产物态全客户端真壳组装与表面闭集雷达（`AppWebEntry` + 全部启用的上游 built `client.js` + `lib/client/index.js` + `slots`/`shortcuts`/`contextMenus`/`theme` + 8 国语言 + `/dsh/` `baseURI` + `dispose()` + `RemoteMock`） | `pnpm test:spec` |
| [`tests/host/scenario-transcript.spec.ts`](../tests/host/scenario-transcript.spec.ts) + [`tests/fixtures/scenarios/`](../tests/fixtures/scenarios/) | `spec` | 5 · 2 | **提交的多轮会话转录**：4 条 normalized 不动点剧本（`open-matter-ask-sealed`、`ifc-hard-deny-and-taint`、`timed-question-timeout-resume`、`external-isolation-and-ref-deny`；其中 `timed-question-timeout-resume` 与 `external-isolation-and-ref-deny` 含 `workspace.expected/` 世界快照核验，另 2 条为 in-code 世界断言），同一 `session[.N].v4.jsonl` 既是 `dsh-llm-replay` 输入又是期望输出（照 `vendor/dsh/snapshots/AGENTS.md`）；`DSH_SNAPSHOT=replay` 逐字节比对、`refresh` 写回；写回与回放前均过 `assertNoUnknownToolInTranscript` 反投毒守卫并附磁盘与会话日志世界断言 | `pnpm test:spec` |
| `tests/composition/*.spec.ts` | `spec` | 1 | 构建后 `lib/` 自闭性、根导出收敛、`Loader.unwrapExports` round-trip 导出守卫、`createConfigProjector` 无副作用 JSON Schema 2020-12 投影与 classic-script 校验 | `pnpm test` |
| `tests/composition/*.e2e.ts` · `tests/core/*.e2e.ts` | `e2e` | 1 · 4（产物/子进程面） | **裸 Node ESM**（无 `tsx`、无 Vitest alias）直接 `import()` `lib/index.js` / `lib/roster.js`、核验无 default export、全部 `@deepseek-ai/*` 运行时导出并挂卸真实 `Context`；以及子进程 `fail-loud` `unhandledRejection` 生存边界 | `pnpm test:e2e` |
| `tests/checks/*.test.ts` | `checks` | 门禁负控 | V2 机械门禁负例（prove-it-red）、测试跑器防空跑与静音背压、冻结 CDP 旅程纯核与 `withPageStyle` 几何负控、通用黑匣子与跨源对账单测、[`checks/eval/`](../checks/eval/README.md) 评分/配置/统计/蜕变与 `--judge-calibration` 负例单测、保护地板（门注册表与负控探针集合闭集，唯一清单见 [`gate-probes.baseline.json`](../tools/maintenance/gate-probes.baseline.json)，删/加必须改基线）与 Lint 规则集指纹（`.oxlintrc.json` 规范化 SHA-256 + staged `extends` 守卫） | `pnpm test:checks` |
| `probes/cdp/webui-frozen-journeys.ts` | `cdp`（Opt-in / CI） | 4 · 5（浏览器面） | 真 `bin` + 真 profile + `--patch` 回放 + `/dsh/` `prefix-proxy.ts` 驱动的 **J1–J12** 冻结 Web 旅程（首步深想/指派、原生 `timed` `ask_user_question` 芯片拍板、多事项卡、右栏溯源、AmbientDock、Routine、归档恢复、快捷键平权、专席表面态、`Page.reload()` 恢复、Brand/主理人护栏与后台轮询、V6 资料库 FTS5 试搜/打法库脱敏导出、冷启 RPC 预算 + 3× WS 断流恢复 + 并发双击单飞，前后端双核验，含会话 JSONL 零 `approval/asked` 原生授权断言） | `pnpm cdp:journeys` |
| `probes/cdp/webui-ux-walk.ts`（`--dirty-seed`） | `cdp`（Opt-in / CI） | 4（浏览器脏态面） | 在 `runtime/e2e/runs/` 隔离 home 预埋脏态（含 Lite-IFC 审计流水）并实测 UI↔落盘闭环 + 全屏全页签（含 `--lang en --scheme dark` 暗色英文与跨面板角标核对）与 5 视口（`1440×900`/`1280×800`/`1024×768`/`1024×560`/`720×450`）确定性物理（含窗口拖拽遮挡 `evaluateWindowDragRegions`、主动键盘焦点环 `ringCutBy`、移动输入框防压扁）与 `en` 纯净度不变量（[`probes/cdp/geometry-invariants.ts`](../probes/cdp/geometry-invariants.ts)） | `pnpm walk:dirty` |
| `tests/live/*.live.e2e.ts` | `live`（默认随 `pnpm test` 执行；直读 DSH 原生 `.credentials.yaml` 或 `DEEPSEEK_API_KEY`，未配置或 `ASSISTANT_SKIP_LIVE=1` 时显式自跳） | 4·5（真模型面） | 经 `@deepseek-ai/dsh-credentials-local` 隔离投影驱动真 `deepseek-official` / `deepseek-account` 跑一条封密档顾问冒烟：真模型回话 + 磁盘会话日志可独立重读 + 计量非零 | `pnpm test` / `node checks/test/run.ts --lane live` |
| `.github/workflows/e2e.yml` | 真模型证据的 CI 载体（`schedule` + `workflow_dispatch`，**不随 push/PR 触发**） | 4·5 | 定时或手动跑 `--lane live`；缺 `DEEPSEEK_API_KEY` 时 preflight **失败**（不报「全跳过还绿」）。不随提交触发的原因：密钥是否配置是配置事实，与任一提交无关，push 触发只会让每次提交都带一条零信号红 | Actions 手动触发 / 每日 18:00 UTC |
| `checks/release/release-smoke.ts` | 发版地板 | 4（子进程产物面） | `pnpm pack` → 干净 profile 真安装 → 证明 `cabinet-host` + `cabinet-roster` 经裸包名解析后 ACTIVE | `pnpm release-smoke` |
| `checks/release/dist-freshness.ts` | 发版地板 | — | 重算 `_dist` tarball 侧车的 `sourceHash`/`sha256`：旧包或随包输入已变即红；无本地 tarball（干净 clone / CI）显式 skip | `pnpm dist-freshness` |
| `checks/eval/run.ts` | `eval`（Opt-in） | — | behavioral suite（`checks/eval/suite.yaml` + `cases/*.yaml`，含 `compaction_and_chaos`、`unrelated_negative_controls`）+ 蜕变等价触发回归 + `auditEvalCases` Rubric 预检（`--mode replay\|noop\|live`、`--metamorphic`、`--seed`、`notTested` 独立汇报） | `pnpm eval` |

---

## 三、改动面 → 推荐可信证据速查（流程提醒，非硬门）

| 改动面 | 推荐命令 | 补充实证要求 |
|---|---|---|
| `packages/dsh-smart-assistant/src/core/**` | `pnpm typecheck && pnpm build && pnpm test:spec` | 补对应边界/互补反例单测 |
| `packages/dsh-smart-assistant/src/host/**` | `pnpm typecheck && pnpm build && pnpm test && pnpm verify` | 触及 Prompt/工具/路由/IFC 时补真实 DSH 闭环回放或黄金快照 |
| `packages/dsh-smart-assistant/src/client/**` | `pnpm check:ui`（含 `build` + `tests/client` + `verify:fast` + `cdp:journeys` + `walk:dirty`） | 同步过 `.agents/skills/client-ui-contribution/SKILL.md` 六刀 UI 收口检查清单 |
| `patches/*.patch.yml` / `presets/assistant/skills/**` / `packs/**` | `pnpm verify` + Prompt/Tool 快照 + `pnpm eval -- --mode replay --metamorphic` | 改模型可见行为契约且具备可用 Key 时，补跑 `pnpm eval -- --mode live` 多轮验证（无 Key 如实记 `BLOCKED`） |
| `checks/**` / `tools/**` / `probes/**` | `pnpm typecheck && pnpm test:checks && pnpm verify` | 新增门禁须在 `tests/checks/` 配负例红测 |
| `docs/**` / `notes/**` | `pnpm verify`（干净 clone 首跑先 `pnpm build`：Gate 7 以 scratch 构建对 `lib/` 做新鲜度校验） | 保持链接、路径与生命周期一致 |
| 发包前验收地板 | `pnpm check:ci` → `pnpm export-dist` → `pnpm e2e:release`（发布面 9 条检查的唯一清单，见 [`reference/commands.md`](reference/commands.md)） | 全部真实跑绿，阻塞项如实报告 |

---

## 四、开发运行态分叉说明（`tsx` 回落 vs `built` 模式）

- `tools/dev/dsh.ts`（[`tools/dev/launch-mode.ts`](../tools/dev/launch-mode.ts)）默认优先走已构建的 `vendor/dsh/apps/cli/lib/bin.js`（`built` 模式）；优先比对 [`tools/dev/vendor-stamp.ts`](../tools/dev/vendor-stamp.ts) 写出的内容寻址印记（`runtime/state/vendor-artifacts.stamp.json` 的 `vendorSha === HEAD`），仅在尚未生成印记的旧本地树上回退 `vendor/UPSTREAM.md` mtime 比较；一旦缺建、SHA 不符、无有效印记且产物过旧或显式设置 `ASSISTANT_DSH_FROM_SOURCE=1`，即静默回落 `tsx` 源码模式（通过 `tsconfig.tsx.json` 映射 `@deepseek-ai/*` 到 `src/`，会掩盖 `const enum` 擦除类构建缺陷）。
- 强制验证真实 `built` 运行态时，请确认未设置 `ASSISTANT_DSH_FROM_SOURCE=1` 且先跑一次 `bash tools/dev/prepare.sh` 补齐全部 `vendor/dsh` 产物并落盘印记（随后运行 `pnpm dsh --profile dev --dump-config` 即可确认进入 `built` 模式），或直接运行 `pnpm test:e2e` / `pnpm release-smoke`。

---

## 五、插件测试五级台阶（DSH 政策投影）

> 本节是 `vendor/dsh/docs/testing.md`「Test the real entry path」与 `vendor/dsh/packages/AGENTS.md`「Plugin exports」在本仓的投影。台阶按**事故成本**排：越便宜的越挡贵事故。台阶不是新车道——1 落 `composition`，2–3 落 `spec`，4 落 `spec`（进程内）与 `e2e` / `cdp` / 发版地板（子进程与浏览器），5 落 `spec` 金样。

| 台阶 | 抓什么失败 | 本仓最小形态 | 反例 |
|---|---|---|---|
| **1 导出形态守卫** | Loader 丢弃命名空间；`default` 与 named 两份定义漂移；`inject` 丢失 | 门禁 2 机械拒 `export default`（含 `export { x as default }`）并要求具名 `name` / `inject` / `apply`；[`v2-bundle.spec.ts`](../tests/composition/v2-bundle.spec.ts) 对 built `lib/` 做 `Loader.unwrapExports` round-trip | 只测 `apply` 的行为 |
| **2 行为 spec** | 逻辑、边界、错误路径、事件顺序、竞态 | 真依赖（`mountAgentLoopTestDependencies`），只 stand-in 模型 / 网络 / 时钟；从注册后的**真入口**调（`ctx.tools.execute()`、`agent.followup()`）；`installLlmReplay` 必 `assertConsumed()`；断言落 session log 与磁盘 | `ctx.provide('tools', 假对象)` + 手搓 `FakeAgent`——只证明"桥能过字节" |
| **3 注册生命周期** | dispose 后贡献残留；原生 built-in 被误删 | 注册 → 断言存在 → `fiber.dispose()` → 断言移除，且 `read` / `glob` / `ui-sidebar` 等原生 built-in 不受影响 | 只测 register，不测 dispose |
| **4 REAL composition** | 插件在真实 Loader / 组合下不工作；bundle patch 行不生效 | 进程内 `boot()` 读真 profile + bundle patches（照 `vendor/dsh/apps/cli/tests/web-agent-presets.e2e.ts` 的 `bootWeb`），禁 webserver / hmr / telemetry、钉 storage 根；断言 fiber ACTIVE、registry 内部状态、持久化与模型可见面。子进程产物面由 `release-smoke`（发版地板）承担，浏览器面由 `cdp:journeys` 承担 | hand-built `ctx.plugin()` 当作**唯一**组装证据 |
| **5 组装转录** | 模型可见 schema / prompt / 日志漂移；多轮旅程里工具**结果**漂移（世界断言只证"算成功"，金样证"算出的是这个数"） | 单轮金样：`prompt-and-schema-snapshot` 冻结每面 prompt / tool-schemas / initial-context / session-log；多轮金样：`scenario-transcript` 冻结整条旅程的父子会话日志（[`tests/fixtures/scenarios/`](../tests/fixtures/scenarios/)，一份 JSONL 既是回放输入又是期望输出）；均用 `dsh-session-snapshot` 规范化器 + 本仓类型化 token（`{{dshHome}}` / `{{tempRoot}}` / `{{timestamp}}` / `{{mtr:N}}` / `{{dsp:N}}`）；`DSH_SNAPSHOT=replay` 只读进 CI，`refresh` 后每个 diff 人工过目 | 用单测断言字符串常量；refresh 不看 diff；只断言"工具被调用"而不看它的 `tool/result`（曾放过 `cabinet_calc` 参数形状错误） |

**每个新测试文件必须能回答**：它守哪一级台阶；引入目标回归时哪条断言会红（§七「负控」）。

**三轴 + 相反证据（2026-12-20 Round-1 复盘）**：每条修好定义至少逐条回答：① **值域**——`undefined` / `null` / `[]` / `""` / 未知枚举 / 错类型 / 解析失败各自是什么结果；② **表示**——同一语义的别名、包装、编码、大小写、全半角、别名路径是否同一判定；③ **时序**——失败 / 取消 / 撤销 / 重试 / 重启后的状态与副作用（预算、staging、锁、文件）还在正确位置吗；④ **相反证据**——用 `rg` 找到的既有测试/合同句子，逐条裁为合同赢（改测试并写引用）/ 有例外（写进修好定义）/ 纯旧实现（改断言）。每条给 `it()` id 或“不适用 + 理由”，不能只贴原复现。落点是缺陷卡模板与 `report-bug` 填写点，不是新增文档规约。
两条配套纪律：① **元测试必须见过红**，且判据不得由被测实现的同一张清单派生（`PATH_PROP_RE ≡ SINGLE_PATH_KEYS` 就是同义反复，实现漏一项测试面同步缩小）；
② **基线豁免小而可审**：`SELF_FENCED_PATH_PARAMS` 这类白名单必须逐条写理由，并交叉断言条目仍存在于真实工具面，防止死条目变成永久豁免。

**提交时构造防呆与高危对抗复核（2026-12-21）**：四轮缺陷复盘表明，仅靠事后审计与单格补丁测试无法在提交时刻拦住整类回归。高危面（安全/IFC、知识隔离、核验、持久化/同步/迁移、状态机/并发路由、跨表面共享状态）执行四条常驻纪律：
1. **动手前四条构造铁律**：① **SSOT**——规则、解析器、快捷键与状态谓词全仓只留一份权威定义；② **编译期穷尽**——变更检测、同步比对与枚举映射用 `Record<keyof T, ...>` 或 `never` 穷尽检查，让 `tsc` 在新增字段时直接报红；③ **Fail-Closed 与解析归一化**——损坏文件经 `ReadResult` fail-closed，敏感数据在入口隔离，多写法比对一律「单遍解析归一化 → 语义比对」而非正向拼字符串变体；④ **不变量优先**——用一句话写出模块不变量并直接表达，不靠叠加特判 `if`。
2. **永久域内不变量套件直进 `spec` 车道**：停止按轮次堆叠 `roundN-*` 补丁测试文件。存量 `roundN-*` 文件名由 [`checks/test/asset-discipline.baseline.json`](../checks/test/asset-discipline.baseline.json) 棘轮冻结，只降不升；新文件必须命名所守的域，不得再以审计轮次命名。双路差分对拍（如 `checkCitations` vs `readCitedSource`、`resolveKnowledgeIngestTarget` vs `discoverKnowledgeDirectory`、`evaluateToolPolicy` vs `TOOL_CATALOG`）、持久化往返/损坏/上限边界、确定性 `Mulberry32` 随机属性检验与单源 UI 矩阵直接落入 `tests/{core,host,client}/` 常驻运行（随每次 `pnpm test:spec` 拦截）。
3. **分级提交前 fresh-context 对抗复核**：触及高危面或 P0/P1 修复时，提交前按 [commit-adversarial-review](../.agents/skills/commit-adversarial-review/SKILL.md) 另起无作者上下文的只读 subagent，仅喂 `git diff` + 合同 + 调用方，执行 4 枪证伪（正常路径回归 / 同源漏改表面 / 边界与嵌套反例 / fault-enforcing 与迁移保真审计），并显式输出 `Attention`（含同厂商盲区）、`Dropped`、`Unproven` 与具体 `Decision Changed`。纯文档、样式与文案改动豁免。
4. **小提交、二犯必重构与子代理反官僚制衡**：避免把数十个无关缺陷打包进单个提交；同一根因类第二次出现缺陷时，禁止再叠 `if` 补丁，必须重构其模型或单一事实源；派给子代理的 kickoff 验收 bar 即全部 bar，子代理不得私加 gate 或就单向可逆工程细节反问阻塞。高危面或门禁自扫描文件的提交须携带 `Class-Premise: M<n> — <被证伪前提；L1 重切>`，由 `commit-evidence` 在 pre-push/CI 机械检查（仅当 `checks/eval/suite.yaml` 经 YAML 严格 parse-and-compare 证实只更新 `pins.code_sha`/`pins.prompt_sha` 为合法 40 位十六进制 SHA 时豁免，其余任何阈值、缓存、模型、数据集或套件改动仍硬拦）；旧历史仅按 pinned baseline 提交的祖先关系跳过，不按作者日期过滤。

### 端到端探索与下沉（2026-12-25 Story Charter pilot）

- **探索与回归分轨**：Story Charter 探索是低频、隔离（`runtime/e2e/`）、**不进 PR 阻断门**的通道；探索发现用 `BUG-NNN`（`source: e2e`）留证，再按五级台阶下沉成确定性资产。PR 阻断门仍零 LLM。
- **下沉优先**：新增 E2E 断言前先回答「为什么更低一层看不见这个失败类」；能落到 core spec / host / client happy-dom / in-process boot 的，不留在 CDP。J1–J12 的审计见 2026-12-25 Story Charter pilot 记录。
- **冷启动就绪是显式边界**：onboarding 退场期 `#root` 仍 `inert`；CDP 入口在点 composer / 开菜单前必须 `waitForAppInteractive()`（`probes/cdp/app-ready.ts`），不要用固定 delay 赌（BUG-1085 / BUG-1086）。
- **BUG 卡记「最早可拦截层」**：探索发现的缺陷写清本来该由哪一层接住；找到就补那一层的确定性资产（例：BUG-1088 → host 状态投影的 `mattersError`），找不到就写为什么只能 E2E。
- **切片前探索**：用户可见切片 / 重要 UX 改动收口前，至少跑一次 Story Charter 探索（或写明为什么没有）；发现只报 `BUG-NNN`，不进 PR 阻断门。
- **E2E 预算只降不升**：E2E 的墙钟、断言条数与行数只降不升；新增 E2E 断言先过「为什么更低层看不见」；模型大版本升级后做减法。
- **四条零**：探索 / 走查的每个页面挂四条零——无 4xx/5xx、无未捕获异常、无未处理 Promise、无 console 报错（复用 CDP driver 的 `failedRequests` / console 绊线）。
- **`source: e2e` 有 kill criterion**：连续两轮 pilot 无新真 bug 或误报过半，停这条通道。

## 六、按插件类型选级

| 本仓面 | 类型 | 必选台阶 | 当前载体 |
|---|---|---|---|
| `cabinet-host`（`src/index.ts`） | tool + service 混合，进模型可见面 | 1 + 2 + 3 + 4 + 5 | 1：门禁 2/12（含 `dsh-smart-assistant` 真实 `NodeNext` `.d.ts` 编译验证）+ `v2-bundle.spec`；2：`real-loop-replay-and-chaos`（`.jsonl.zstd` 冷恢复）/ `cabinet-host-and-roster` / `cabinet-service-contracts` / `scenario-transcript`（4 条世界断言剧本）/ `tool-policy.spec`；3：`cabinet-host-hmr-safety.spec` + `companion-and-mcp-containment.spec`；4：`cabinet-composition.spec`（`bundlePatchPaths` 闭集）+ `companion-and-mcp-containment.spec`（独立 Reference Companion Bundle 零改核 `boot()` + 模拟全局 MCP 四面围堵）/ `built-esm.e2e.ts` / `release-smoke`；5：`prompt-and-schema-snapshot`（单轮）+ `scenario-transcript`（多轮） |
| `cabinet-roster`（`src/roster.ts`） | service（认证路由 / 根会话桥），用户可见 | 1 + 2 + 3 + 4 | 1：门禁 2；2：`cabinet-routes.spec` + `tests/host/cabinet-routes-real-http.spec.ts`（真 HTTP + RMW `409`）；3：`cabinet-host-hmr-safety.spec`（宿主机半边）+ `slot-runtime-integration`（客户端半边）；4：`cabinet-composition.spec` + `cdp:journeys`（含 `/dsh/` 反代） |
| 客户端半边（`src/client/`） | client UI | 2 + 3 + 4（产物壳 + 浏览器面） | `cabinet-ui-slots` / `reader-and-markdown` / `ux-invariants-contracts`（happy-dom）；`slot-runtime-integration`（built `lib/client/index.js` + 真 `SlotTestRuntime` + `RemoteMock` + `en` 纯净度）；`assembled-web-boot`（产物态全客户端真壳组装 + 表面雷达 + 8 国语言 + `/dsh/` + `dispose()`）；浏览器面 `cdp:journeys`（J1–J12）+ `walk:dirty`（5 桌面/窄轨视口 + `390×844` 移动端 + 暗色英文 + 跨面板角标 + 拖拽遮挡 + 主动焦点环遍历）+ `probes/cdp/explore-kit.ts`（含 `withPageStyle` 负控）与 `pnpm dev:probe` 跨源对账 |
| `patches/*.patch.yml` 组合层 | bundle | 4 + 静态门 | 门禁 3 / 4 / 8；浏览器面 `cdp:journeys`；子进程产物面 `release-smoke` |
| `packages/dsh-smart-assistant/src/core` | 零依赖纯核 | 2 | `tests/core/*.spec.ts` |

## 七、跳过、负控与世界验证语义

- **跳过 ≠ 通过。** 跑器对非 `live` 车道 `skipped > 0` / `todo > 0` 直接判 fail（比 DSH 更严）；`live` 车道缺 Key 时显式自跳并打印 `SKIP` 明细，绝不混进绿名单（见 §八）；`BLOCKED` 必须带原因（缺 Key、缺 Chrome）且绝不进绿名单；`cdp:journeys` 的 exit 2 就是 BLOCKED 而非 PASS。
- **负控是义务，不是美德。** 新门禁必在 [`tests/checks/`](../tests/README.md) 配红测；新守卫要"见过红"（临时引入目标回归看红，再恢复）才算证据；"应该会红"不算。
- **验世界，不信自报。** 断言读磁盘、读 session log、读 registry，不读 assistant 说的"已完成"；未涉文件逐字节相同（`Mb == 0`）；UI 确认页 ≠ 后端落盘。
- **金样三模式。** `DSH_SNAPSHOT=replay`（默认，CI 已钉死）只读比较；`refresh` 写回 `tests/fixtures/prompt-snapshots/`（单轮五面金样 + Lossy Printer 必含标记与路径泄漏断言）与 `tests/fixtures/scenarios/<name>/session[.N].v4.jsonl`（多轮旅程转录）下的期望；[`checks/test/run.ts`](../checks/test/run.ts) 默认阻断任何刷新环境变量（`DSH_SNAPSHOT=refresh|update` / `CABINET_UPDATE_SNAPSHOTS` / `UPDATE_SNAPSHOTS` / `VITEST_UPDATE_SNAPSHOT`，CI 严格禁止，本地须显式 `--allow-snapshot-refresh` 且**每个 diff 必须人工过目**）——金样是场景作者拥有的期望，不是实现自产的答案；`record` 模式本仓暂未接入（回放已覆盖模型流，真模证据走 §二 `live` 行）。多轮场景是**归一化不动点**：提交的 `session.vN.jsonl` 经 `dsh-llm-replay` 的 `file` 路径读入当假 LLM，真循环跑一遍后收割、用与写回同一条管线规范化，结果必须与提交文件逐字节相等；`refresh` 连跑两次零 diff 才算不动点成立。写回用逐角色 `normalizeSessionSnapshot` + 跨日志 `redactSessionSnapshotIds`（保留 header `version`，文件才是合法回放输入），**不用** `normalizeSessionSnapshots`（它剥掉 `version` 以便 v3/v4 可比，故不可回放）。计量边界（wall clock、临时路径、会话 ID）由 `dsh-session-snapshot` 规范化器与 `{{timestamp}}` token 吸收，本仓领域身份（`mtr-` / `dsp-` / `mp-` / `pin-` 前缀的随机 ID）由 `tokenizeDomainIds` 按首次出现分配 `{{mtr:N}}` 等类型化 token；不得靠放宽期望来消抖。
- **flake 诊断只读。** `node checks/test/run.ts --repeat N` 是显式 opt-in 的 flake 诊断，不是 retry：默认 `pnpm test` 仍单跑且 retry=0，任何一轮失败仍非零；它报 first-attempt 与 `pass^k`（含缺报告崩溃轮次 `missingAttempts`），不把重复当门禁放宽；可叠加 `--shuffle` 透传 Vitest `--sequence.shuffle` 排查同文件顺序依赖。`vitest.config.ts` 显式开启同文件 `restoreMocks` / `unstubGlobals` / `unstubEnvs`，`checks/test/preload.ts` 的 `afterEach` 复位 `vi.useRealTimers()`。失败时跑器保留 Vitest JSON 报告（无报告崩退时写 `worker-crash-attempt-N.json`；CI 失败时上传 `vitest-failure-report` 与浏览器 E2E 证据 `cdp-failure-evidence` artifact），成功时只输出 top-N 慢文件耗时。
- **mock 白名单。** 只 mock LLM（`installLlmReplay` / `MockLlmServer`）、外网、时钟；`ctx.provide('tools' | 'agents' | 'systemPrompt', 假对象)`、客户端测试在共享夹具外散装 `ctx.provide('sessions' | 'remote' | 'modelDirectories', 假对象)` 与手搓 `FakeAgent` 是私域脆 Mock，全仓 `tests/` 机械禁止（门禁 2，AST 检查含 `h.makeFakeAgent` 与常量服务名）；`as-never` 存量基线（`checks/gates/as-never-casts.baseline.json`）已压降至 `10 文件 / 13 指纹 / 14 处`，只降不升；核心控制接缝由 `tests/host/cabinet-real-controller-seams.spec.ts` 以零 stub 真 Web 栈覆盖（含 `rotateSeat` 原地 retarget `ScheduleService` 与 `SessionController.rename` 拒 subagent / `blank` 切换）。

### 共享宿主机 CPU 预算与优先级让路

多仓共用开发机时，测试与重型校验**主动让路**（不是性能优化，是为了不饿死日用 `dsh web`、编辑器与浏览器）。单一事实源是 [`checks/test/cpu-budget.ts`](../checks/test/cpu-budget.ts)：

- **Vitest 并发上限**：`max(1, min(2, floor(cores / 2)))`（10 核机 = `2`；2026-12-20 实测 `3` 会偶发超时、`2` 全量绿）。[`vitest.config.ts`](../vitest.config.ts) 继承同一预算，[`checks/test/run.ts`](../checks/test/run.ts) 无条件传 `--maxWorkers=<N>` 并从子环境剥离 `VITEST_MAX_WORKERS`（防止 Vitest 内部 `parseInt` 把无效值/`0` 变成 `NaN`/`0` 而静默回落到 `cores - 1`）。`maxWorkers` 约束并发任务数，在 `isolate: true` 切换文件异步停旧 worker 时瞬时存活进程数可能略高。
- **`typecheck` 与重型分析器上限**：[`checks/verify/typecheck.ts`](../checks/verify/typecheck.ts) 默认封顶 `2` 个并发 `tsc`；[`checks/verify/run-budgeted.ts`](../checks/verify/run-budgeted.ts) 为 `oxlint` / `jscpd` 注入 `max(1, min(4, floor(cores / 2)))` 的 `--threads` / `--workers`，并默认 `GOMAXPROCS`（`tsgolint`）与 `RAYON_NUM_THREADS`（`tsdown`）。
- **调度优先级让路**：测试、门禁、`probe-gates`、`eval` 与 CDP 探针均幂等调用原生 `os.setPriority(0, PRIORITY_BELOW_NORMAL)`（POSIX `nice=10`，子进程继承且嵌套不叠加）；不给交互式 `pnpm start` / `pnpm dsh` / `pnpm e2e:ui` 降权。
- **覆写环境变量**：`ASSISTANT_TEST_WORKERS`（优先于 `VITEST_MAX_WORKERS`）、`ASSISTANT_TYPECHECK_WORKERS`（优先于 `ASSISTANT_TOOL_WORKERS`）、`ASSISTANT_TOOL_WORKERS`、`ASSISTANT_TEST_NICE=0|false|off|1..19`。

## 八、有意分歧登记

与 DSH 原生做法不同、且经拍板维持的本仓立场（改立场先改这一节）：

| DSH 做法 | 本仓立场 | 理由 |
|---|---|---|
| per-file 100% 覆盖率门（死代码探测器） | 拒覆盖率 KPI；`pnpm test:coverage` 只出报告不设阈值 | 宪法第 2 条；`packages/dsh-smart-assistant/src/core` 纯核可单独评估 per-file 阈值（未拍板） |
| e2e 层 `retry 2` | 全层禁 retry | 反假绿；抖动靠 `repeat >= 3` 并列报 `pass@k` / `pass^k`，不靠重试遮蔽 |
| `describe.skipIf(!key)` 自跳保持 CI 绿 | 跑器对非 `live` 车道 `skipped > 0` 即 fail；with-key 冒烟归入单独 `live` 车道（默认随 `pnpm test` 运行，无 Key 时显式打印 `SKIP` 明细，不混进绿名单） | 跳过必须可见，不能混进绿名单 |
| `dsh-loader-smoke` 子进程冒烟 | 不接入 | 面向 example bin；本仓无 bin，子进程面由 `release-smoke` / `cdp:journeys` 承担 |
| benchmarks 性能门 | 不做 | 本仓无热路径预算需求 |
| 8 份 vitest 车道配置 | 单配置 + [`lanes.ts`](../checks/test/lanes.ts) 后缀语法（孤儿 / 歧义报错、`spec` 车道禁 `child_process`） | 本仓规模；车道语法比 DSH 更严 |

## 九、关键决策与已否决路线（唯一正本在 `notes/`）

- **测试与评测决策正本**：[共享宿主机 CPU 预算与进程优先级让路](../notes/implemented/testing/2026-12-24-shared-host-cpu-budget-and-priority-yielding.md) · [错误类别注册表与类级棘轮：把七轮复发的缺陷类别变成机械记忆](../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md) · [提交时质量前移：构造性防错、域内不变量套件与分级对抗复核](../notes/implemented/testing/2026-12-21-quality-at-commit-constructive-invariants-and-adversarial-review.md) · [双系统运行态熔断护栏与研发态 Harness 硬化](../notes/implemented/architecture/2026-12-14-runtime-circuit-breakers-and-harness-hardening.md) · [四平面 DSH-First 测试工程与 Opt-in 评测](../notes/implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md) · [插件测试五级台阶内化](../notes/implemented/testing/2026-11-30-dsh-test-ladder-adoption.md) · [提交的多轮会话转录归一化不动点](../notes/implemented/testing/2026-11-30-committed-scenario-transcripts.md) · [薄宿主单责协调、结构防呆与真接缝验证转向](../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) · [CI 环境前置断言、按钉位缓存与收尾去重](../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md)
- **已否决禁区（重提前先读重启条件）**：[重型外部 Eval 框架 / 行覆盖 KPI 与 CI retry / 在线浏览器与未校准 VLM 进 PR 阻断门](../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) · [为缩短套件墙钟拆出探针表车道](../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md)（A/B 证明收益落在负载噪声内；重启条件是「连续 3 次暖跑中位数里该文件 ≥50% 且 ≥15s」） · [机械剥离源码 BUG-NNN 注释 / 注释混入高危复核 / 未消融删运行态提示词 / 同模型辩论当有效门票](../notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md)。
