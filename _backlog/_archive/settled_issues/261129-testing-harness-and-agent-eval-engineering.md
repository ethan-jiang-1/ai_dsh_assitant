---
status: 已结
opened: 2026-11-29
---

# 收口卡：测试资产重构、DSH-First 闭环回放与生产级 Agent 行为评测体系

> 立卡：2026-11-29 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented（[2026-11-29-testing-harness-and-agent-eval-engineering.md](../../../notes/implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md)） ｜ 审查：agent（PASS，全仓 `pnpm check`、冻结 CDP、回放 + 1998 蜕变基线及负例红测全绿；无 `DEEPSEEK_API_KEY` 真模抽测诚实记 BLOCKED） ｜ 可关闭：是 ｜ 结案：2026-11-29

**问题与期望结果：** 经对本仓现存 17 个测试文件、探针、模型可见面与 `ai_dev_harness_testing` 四条研究线（`RE-01..RE-04`）的系统对照审计，本仓在静态门禁与纯核单测之外存在 5 处结构性缺口：① 全仓 **0 条自动化 Agent 行为/轨迹评测**，`cordis.patch.yml` / 12 份技能 / V5 多事项分流 / 三档安全隔离 / 无工具记忆巩固全靠人工体感或一次性脚本验收，极易落入 `fail-plausible` 与换模/改词负翻转；② `tests/host/` 与 `tests/client/` 大量手搓脆弱 Fake，却未利用 `vendor/dsh` 已经打磨成熟的 7 套公开发布 `test-support` 包与 `sdk-client`；③ 浏览器验证停留在静态首屏，V5 交互脚手架一次性用完即弃；④ `probes/diagnose/diagnose-core.mjs` 滞后于 V5 架构且缺“工作区只读快照差分（`Rc/Rb/Mb`）”抓附带损伤；⑤ 测试跑器缺真实执行用例数 `> 0` 校验、`lanes.mjs` 存在正则误计，且 `checks/release/README.md` 与 `release-smoke.mjs` 存在语义漂移。本卡以 **DSH-First（最大化复用 `vendor/dsh` 原生能力、零修改 `vendor/dsh/`、不引入外部重型 Eval 框架）** 为核心纲领，分 5 个垂直切片（`TE-S1..TE-S5`）建齐「四平面正交测试与 Agent 评测体系」，让每次改代码、改 Prompt/技能或换模型都有硬尺子可依。
**当前情况：** `TE-S1..TE-S5` 全部交付并在 `feat/testing-harness-and-agent-eval` 验证收口；调研专题 [261129-testing-harness-and-agent-eval-architecture](../research/261129-testing-harness-and-agent-eval-architecture/README.md) 随本卡双归档，五条质量宪法与四平面矩阵已沉淀至 [docs/testing.md](../../../docs/testing.md)、[AGENTS.md](../../../AGENTS.md)、[docs/decisions.md](../../../docs/decisions.md) 与 [.agents/skills/pre-push-evidence/SKILL.md](../../../.agents/skills/pre-push-evidence/SKILL.md)。
**未决问题：** 实机 `DEEPSEEK_API_KEY` 在当前 `.env.local` 与环境变量中均未配置，`pnpm eval -- --mode live` 已以 exit 2 诚实报 `BLOCKED`；后续在具备可用 Key 环境下补充首轮真模实跑与人工抽读（见 `## 仍未取`）。
**下一步：** 已结案并双归档至 `_backlog/_archive/`；后续按 [docs/testing.md](../../../docs/testing.md) 定期运行 `pnpm check`、`pnpm cdp:journeys` 与 `pnpm eval`。

---

## 外部结果三要素

- **触发条件**：维护者或 Coding Agent 修改本仓业务逻辑、宿主钩子、客户端槽位、`cordis.patch.yml` 预设提示词、12 份英文策展技能、示范模板，或准备切换底座 LLM 版本、执行发版前验收。
- **用户与维护者得到什么**：
  1. **防假绿、高信噪比的测试底座（Plane 1）**：测试跑器核验真实执行用例数 `> 0`、`testCount` 口径准确、提供静音背压模式、消除 `release-smoke` 文档语义漂移，且 `pnpm diagnose` 升级支持 V5 联邦拓扑（含 `matters.json`）与 V5 轨迹异味扫描；
  2. **零 API 费的真实 DSH 闭环回放与 Prompt/Schema 黄金快照（Plane 2，充分 Leverage `vendor/dsh`）**：直接复用 `@deepseek-ai/dsh-agent-loop-testkit`、`@deepseek-ai/dsh-llm-replay`、`@deepseek-ai/dsh-llm-mock-server`、`@deepseek-ai/dsh-session-snapshot`，在 PR 阶段零费跑通真实 `AgentLoop` + `ToolRuntime` + `SessionStore` + `cabinet-host` 闭环（含多席子代理、Lite-IFC 审批、反投毒记忆、429/断流/超时故障恢复），并自动锁定 3 档预设 + `matter` + `ephemeral` 的模型可见 `systemPrompt` / `toolSchemas` 与 14,000 chars 预算；
  3. **真实 DSH 槽位组件测试 + 冻结回放式 CDP 关键旅程（Plane 2 + Plane 3）**：接入 `@deepseek-ai/dsh-client-test-runtime` + `@deepseek-ai/dsh-remote-mock` 测试真实 `SlotRegistry`，并借鉴 `vendor/dsh/apps/web/tests/scaffold.ts` & `support.ts` 的「`installLlmReplay` + 禁 `session-title-llm` + 锁时钟 + `port: 0`」模式，在 `probes/cdp/` 固化 3–5 条零 LLM 费关键交互旅程，每条旅程**同时断言 UI DOM 与后端磁盘落盘**；
  4. **可重复、防自欺的 Opt-in 生产 Agent 行为评测闭环（Plane 4）**：独立于 `pnpm test` 的 `checks/eval/` 声明式 20–30 题真实错题集与 `pnpm eval` 跑器，基于 `@deepseek-ai/dsh-sdk-client` / `dsh --profile dev-task --json` + `dsh-session-snapshot`（`captureWorkspaceSnapshot`）+ `dsh-session-stats`/`dsh-token-meter` + `diagnose-core` 规则核落地：三重 SHA 钉死、禁缓存、逐试次隔离临时 `DSH_HOME`、`repeat >= 3`、上岗前空操作 FAIL / 回放金解 PASS 自检、`Rc/Rb/Mb` 只读快照差分、Milestone + Minefield DAG 一票清零、1998 蜕变等价触发回归，以及并列输出 `pass@k` / `pass^k` / 条件 NFR / `first-attempt` 报表与克制的离线校准评委诊断器。
- **完成条件**：`TE-S1 → TE-S5` 五个垂直切片全部落地，满足文末 `## 验收标准` 全部 12 条指标（`AC-01..AC-12`），所有新增门禁与评测配置校验均有负例红测自证，`pnpm check`、`pnpm release-smoke` 与至少 1 轮冻结 CDP 旅程全绿（若配置了真实 API Key 则同步产出 1 份真实模型基线评测报告；缺 Key 须在回放模式 + 配置门禁全绿的同时如实标注 `BLOCKED` 项）。

---

## Goal-Driven 执行协议（`/goal` 自主推进纪律）

1. **分支与锚点纪律**：
   - 从 `master` 切出专用工作分支 `feat/testing-harness-and-agent-eval`；
   - **每个垂直切片（`TE-S1..TE-S5`）同步交付「代码 + 测试/负例红测 + 契约/文档更新」**，实跑本片最小可信证据后落 1 个独立 Commit 锚点并回填 `## 切片台账`；
   - 临时产物一律落 `runtime/tmp/<用途>/`（Gate 10），严禁在跟踪文件写入本机绝对用户路径（Gate 11b），提交前逐一核对 `git status`、`git diff --stat` 且禁止 `git add -A`。
2. **七条不可破红线**：
   - **绝不碰 `vendor/dsh/`（铁律底线，Gate 5）**：全程只读消费 `vendor/dsh/` 导出，绝不修改、新增或删除其中任何文件；
   - **最大化 Leverage DSH 原生能力（DSH-First，零造轮子）**：凡 `vendor/dsh` 已公开导出的能力——`dsh-agent-loop-testkit`、`dsh-llm-replay`、`dsh-llm-mock-server`、`dsh-session-snapshot`、`dsh-loader-smoke`、`dsh-sdk-client`、`dsh-client-test-runtime`、`dsh-remote-mock`、`dsh-session`、`dsh-session-stats`、`dsh-token-meter`、`dsh-session-query`、`dsh-session-telemetry`——必须直接复用，严禁手写平行 Fake 或第二套会话/Token 解析器；
   - **严守包依赖与物理分层边界（Gate 1 / 6 / 12）**：上述测试/评测专用 `@deepseek-ai/*` 包仅声明在根 `package.json`（或测试专用）`devDependencies` 中，**严禁**写入 `packages/cabinet-core/`，**严禁**写入 `packages/dsh-smart-assistant/package.json` 的 `dependencies` / `peerDependencies`（保持发包 tarball 零膨胀）；
   - **严禁引入外部重型 Eval 框架（硬规则 8）**：绝不安装 `promptfoo`、`deepeval`、`ragas`、`inspect_ai` 或重型断言 SaaS SDK；
   - **评测不污染日常 PR 速度与双 home 铁律（Gate 9 / 10）**：Plane 4 `checks/eval/` 独立于 `pnpm test`（不把真模型网络调用塞进 `pnpm test` / `pnpm check`），所有跑器强制密封 `DSH_HOME` 在 `runtime/tmp/`，绝不继承 `~/.dsh`；
   - **评测器必须先自检（反假绿铁律）**：`checks/eval/` 评分管线必须内置“空操作（No-op）必判 FAIL + 回放金解必判 PASS”自检；`dsh-llm-replay` 回放用例 teardown 必须调用 `replay.assertConsumed()`；
   - **严守现行红线不退化**：不禁用 `ui-sidebar`（Gate 3）、不破三档物理隔离（Gate 4）、不越薄客户端行数预算（Gate 7b）、`docs/` 不回链 `_backlog/`（Gate 14）。
3. **禁止“测绿即过”的逐片硬证据要求**：
   - **`TE-S1`**：在 `tests/checks/` 构造“0 用例空跑”与“`RegExp.test(` 伪用例”负例，证明跑器红灯阻断、正例绿灯；在 `tests/host/session-diagnose.spec.ts` 为全部新增 V5 异味与 `matters.json` 拓扑关联补齐正反例单测；
   - **`TE-S2`**：证明至少 1 条故意破坏 `cordis.patch.yml` 预算/隔离或故意改坏回放响应的负例会让黄金快照或 `replay.assertConsumed()` 明确报红，再恢复全绿；`dsh-llm-mock-server` 至少真实触发 `429`、`stream_disconnect`、`stall` 三个故障路径；
   - **`TE-S3`**：`SlotTestRuntime` / `RemoteMock` 测试通过 `pnpm test:spec`；冻结 CDP 旅程在无真实 API Key 条件下（`llm-replay` 驱动）真实启动隔离 Web 实例 + 无头 Chrome 跑通，**同时断言 DOM 状态与磁盘 JSON/Markdown 文件内容**，且 `consoleProblems=0`、`exceptions=0`；
   - **`TE-S4`**：对 `checks/eval/` 的配置体检门禁（注释剥离、多 suite `min(repeat) < 3`、未关缓存、同家族 Judge）、只读快照差分（清空源表 RED、删 `None` 键捕获、`T = 0` L0 乱建 `deliverables/` RED）、雷区一票清零（露 `mtr-` ID / 跳 `cabinet_calc` / 直写 `USER.md` / 客厅调 `cabinet_ask`）以及无偏 `pass@k` / `pass^k` / 条件 NFR 全部配齐正反例单测，并在回放模式下端到端跑通完整 20–30 题基线；
   - **`TE-S5`**：蜕变改写与 Judge 校准诊断门禁（零正负例 fail-closed、低 `Youden J`、`ΔJ=0` 但 `ΔTPR/ΔTNR` 反向抵消 `10pp`）全部配单测红绿实证；若有可用 API Key 则执行 1 轮真模型抽测并沉淀首份基线报告至 `runtime/reports/evals/`（不入库，摘要记入收口台账）。
4. **遇阻停点（触发即转 `等人拍板`，绝不强行绕过）**：
   - `pnpm-workspace.yaml` 或 `tsconfig.test.json` 接入 `vendor/dsh/packages/test-support/*` 时出现 `pnpm install` / `pnpm pack-parity` / `pnpm export-dist` 导出污染且无法仅在根 `devDependencies` 隔离；
   - `@deepseek-ai/dsh-client-test-runtime` 与当前 Vitest / Happy-DOM 环境存在不可调和的 DOM 冲突（如必须切换单测环境为 `jsdom` 而触发大规模既有前端单测改造）；
   - Web 冻结 CDP 旅程中 `cabinet-roster` 初始化或 `installLlmReplay` 在真实 Web 组合挂载顺序上出现必须改 `vendor/dsh` 才能绕开的阻塞（严格遵循只读铁律，立即停手上报）。

---

## 切片台账（跨对话 / `/goal` 唯一进度源）

| 切片 | 主题 | 状态 | 核心交付与 DSH 复用点 + 必过证据 | 提交锚点 |
|---|---|---|---|---|
| **TE-S1** | 测试跑器反假绿底座 + `release-smoke` 对齐 + `diagnose-core` V5 异味升级 | 已交付 | ① 修复 `checks/test/lanes.mjs` `testCount()`（新增 `stripNonCode` 排除字符串/正则 `.test(`，全仓静态计数从误计 110 校准为精确 106）并新增 `testDirectiveProblems` 拦截 `.skip`/`.only`/宽抑制；② `checks/test/run.mjs` 增加 `--reporter=json` 真实执行数 `> 0` 与单套件防空跑门禁（`evaluateVitestReport`）、`--quiet` 静音背压与 `--root` 沙箱测试；③ 修正 `checks/release/README.md` 与 `release-smoke.mjs` 语义漂移；④ 升级 `probes/diagnose/diagnose-core.mjs` / `diagnose-probe.mjs` 支持 `shared/matters.json` V5 拓扑关联、5 项 V5 异味及 `dsh-session-stats` `ttftMs`/`decodeMs`/`decodeTokens` 对齐。实证：`tests/checks/test-runner.test.mjs`（4 tests）+ `tests/host/session-diagnose.spec.ts`（5 tests）+ `pnpm check`（18 files / 112 tests / 17 gates）全绿 | `TE-S1` commit（见本分支 `git log`） |
| **TE-S2** | DSH-First 零费闭环回放、24 模式故障注入与 Prompt/Schema 黄金快照 | 已交付 | ① 在根 `package.json` `devDependencies` + `tsconfig.test.json` 合法接入 `@deepseek-ai/dsh-agent-loop-testkit`、`dsh-llm-replay`、`dsh-llm-mock-server`、`dsh-session-snapshot` 及所需 DSH preset/storage/retry 运行时依赖（`vendor/dsh` 零改动，`cabinet-core` 与发包清单零污染）；② 共用脚手架 `tests/host/helpers/real-cabinet-harness.ts` 解析 `packages/dsh-smart-assistant/cordis.patch.yml` 并装配真实 `AgentLoop` + `AgentPresetRegistry` + `cabinet-host` + `cabinet-roster`；③ `tests/host/prompt-and-schema-snapshot.spec.ts` 锁死三档 + `matter` + `ephemeral` 的 15 份黄金快照（`system-prompt`/`tool-schemas`/`initial-context`），验证 `cabinet:brain <= 14,000` chars 与零 dev 技能污染，且含 decoy `AGENTS.md` / 删 `.cabinet-desk` / `includeDefaultRoots: true` / `cabinet-sealed` 注入 `tool-web` 四组红灯负例；④ `tests/host/real-loop-replay-and-chaos.spec.ts` 跑通 `cabinet_open_matter` + `cabinet_ask(wait:true)` 封密子代理计算、Lite-IFC 拒绝/批准审计、非信任态记忆防投毒提案、`/routine` + `ScheduleService`、`replay.assertConsumed()` 负例与 `dsh-llm-mock-server` `429`/`stream_disconnect`/`stall` 恢复及 `RATE_LIMIT`/`TRANSPORT`/`TIMEOUT` 失败可见。实证：`pnpm check`（20 files / 125 tests / 17 gates）+ `pnpm pack-parity`（41 files Parity）全绿 | `TE-S2` commit（见本分支 `git log`） |
| **TE-S3** | 真实 DSH 客户端槽位运行时 + 冻结回放式 CDP 关键旅程 | 已交付 | ① 接入 `@deepseek-ai/dsh-client-test-runtime` + `@deepseek-ai/dsh-remote-mock` 落地 `tests/client/slot-runtime-integration.spec.ts`，验证真实 DSH `SlotRegistry` 挂载、卸载清理（HMR safety）与 Remote RPC 交互；② 借鉴 `vendor/dsh/apps/web/tests/scaffold.ts` & `support.ts` 模式（`installLlmReplay` + 禁 `session-title-llm` + `port: 0` + 非压缩 `.jsonl` 账本核对），在 `probes/cdp/` 建立可复用脚手架与 5 条冻结确定性关键旅程（客厅多事项卡片点击跳转、右栏 `SourceLinkedReader` 溯源、AmbientDock 记忆确认、Routine 面板开关与试跑、专事结案归档），每条旅程**同时断言 UI DOM 与后端磁盘状态**。实证：`pnpm cdp:journeys` 5 旅程全绿（`consoleProblems=0`, `exceptions=0`, `assistantCalls=4/3` 会话）+ `pnpm check`（22 files / 130 tests / 17 verify）+ `pnpm pack-parity` 全绿 | `8b13dc9` |
| **TE-S4** | Opt-in 生产 Agent 行为评测闭环（`checks/eval/` 25 题错题集 + 第 1–2 层硬底盘） | 已交付 | ① 按目录职责收拢至 `checks/eval/`（`checks/eval/cases/` 共 25 条声明式 YAML 覆盖 6 簇：深度分层、反问卷、V5 多事项隔离与客厅整洁、三档安全/Prompt Injection/工具诚实、技能与 `/routine`、无工具记忆巩固）；② 建 `checks/eval/run.mjs`（`sdk-client` `DeepSeekHarness` + 真实 `AgentLoop/cabinet-host/cabinet-roster` + `dsh-session-snapshot` `captureWorkspaceSnapshot` + `dsh-session-stats` + `diagnose-core` 规则核）与 `pnpm eval` 命令，落齐三重 SHA 钉死、禁缓存、逐 `(case, trial)` 隔离临时 `DSH_HOME`、`repeat >= 3`、空操作 FAIL / 金解 PASS 自检、`Rc/Rb/Mb` 差分（修补 `CabinetHostService` 未回落 `agentPresets.defaultId` 之真 Bug 及 `empty-directory` 迁出误报）、Milestone/Minefield DAG 一票清零、`pass@k`/`pass^k`/条件 NFR/`first-attempt`；③ `tests/checks/eval-harness.test.mjs` 全套负例红测（11 tests）+ 25 题×3=75 试次回放全绿（`pass@1=1.000, pass^3=1.000, firstAttempt=1.000, Mb=0`）+ `noop` 全红阻断 | `e4fa27b` |
| **TE-S5** | 1998 蜕变触发回归 + 离线校准评委协议 + 真模抽测与文档收口 | 已交付 | ① 在 `checks/eval/lib/metamorphic.mjs` 实现路由签名抽取/比较与 `MR0` 去 flaky 基线（为 4 个核心路由题配置 `MR0` + 3 类语义等价改写并通过 `pnpm eval -- --mode replay --metamorphic` 123 试次 0 失败实跑）；② 在 `checks/eval/lib/judge-calibration.mjs` 实现非 PR 阻断离线校准评委诊断门禁（零惩罚提示词扫描、先认族后剥前缀异源校验、Agresti-Coull 95% CI、`TPR/TNR/leniency/Youden J` + `ΔJ/ΔTPR/ΔTNR` 反向抵消防线 + 零正负例 fail-closed + `"UNKNOWN"` 逃生口）与 `tests/checks/metamorphic-and-judge.test.mjs`（11 tests）；③ 实测 `pnpm eval -- --mode live --suite safety_tiers_and_calc` 因 `.env.local` 与环境缺失 `DEEPSEEK_API_KEY` 以 exit 2 诚实报 `BLOCKED`；④ 更新 `docs/testing.md` / `docs/decisions.md` / `docs/reference/commands.md` / `AGENTS.md`，沉淀 `notes/implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md` 并双归档 | 见 `TE-S5` 收口提交 |

---

## 四平面架构与 DSH 原生复用映射

完整审计与 `vendor/dsh` 符号表见已定性研究专题：
- 方法论与盲区审计：[261129-re01-re04-gap-audit-and-eval-methodology.md](../research/261129-testing-harness-and-agent-eval-architecture/261129-re01-re04-gap-audit-and-eval-methodology.md)
- `vendor/dsh` 原生能力全盘点：[261129-vendor-dsh-native-testing-and-eval-primitives.md](../research/261129-testing-harness-and-agent-eval-architecture/261129-vendor-dsh-native-testing-and-eval-primitives.md)

| 平面 | 触发时机 | 复用 `vendor/dsh` 核心原生能力 | 绝对不做（减法红线） |
|---|---|---|---|
| **Plane 1 · 门禁与纯核** | 每次 PR（`pnpm check`） | `@deepseek-ai/dsh-session`、`dsh-session-stats` | 禁行覆盖率 KPI；禁 `0` 用例空跑与管道吞码 |
| **Plane 2 · 零费真实 DSH 闭环** | 每次 PR / 发版（`pnpm test`） | `dsh-agent-loop-testkit`、`dsh-llm-replay`、`dsh-llm-mock-server`、`dsh-session-snapshot`、`dsh-client-test-runtime`、`dsh-remote-mock` | 禁手搓重 Fake 替代真实 `AgentLoop`/`SlotRegistry`；禁漏调 `assertConsumed()` |
| **Plane 3 · 冻结浏览器旅程** | 改 UI / 路由 / 发版（`probes/cdp/`） | 借鉴 `apps/web/tests/scaffold.ts` & `support.ts`（`installLlmReplay` + 禁 `session-title-llm` + 锁时钟 + `port: 0`） | 禁在线 Browser Agent 进 PR 门禁；禁 VLM 截屏自判；禁只看前端确认页不验落盘 |
| **Plane 4 · Opt-in 真模型 Eval** | 改 Prompt/技能/预设 或 换模型（`pnpm eval`） | `dsh-sdk-client`、`dsh --profile headless --json`、`dsh-session-snapshot`（`captureWorkspaceSnapshot`）、`dsh-token-meter`、`dsh-session-query`、`dsh-session-telemetry` | 禁引入外部重型 Eval 框架；禁 `repeat=1`/开缓存/同家族自评/提示词写惩罚倍数；禁未校准 Judge 阻断 PR |

---

## 验收标准

按 [`validation-design.md`](../../methods/validation-design.md) 划分行为类别，每条均含正反例与归属命令：

| 编号 | 行为与来源 | 类别 | 输入/前置与互补反例 | 通过/失败信号（硬证据） | 证据归属 | 人工裁决边界 |
|---:|---|---|---|---|---|---|
| **AC-01** | 测试跑器真实执行数门禁与 `testCount` 修复（`TE-S1`） | Deterministic logic | 正例：真实 Vitest 套件；反例：空测试文件（0 executed）、含 `RegExp.test(` 文本 | 空套件非零退出并报红；`testCount` 不再误计正则 `.test(`；`--quiet` 全绿收敛为摘要、失败倾倒断言 | `tests/checks/` + `pnpm test:checks` | 无 |
| **AC-02** | `diagnose-core.mjs` V5 联邦拓扑与 5 项 V5 异味（`TE-S1`） | Deterministic logic | 正例：干净多事项回话（0 误报）；反例：各注入 1 例跨事串味 / 客厅露 `mtr-` / 客厅调 `cabinet_ask` / 财务跳 `cabinet_calc` / 专事套娃 `cabinet_open_matter` | 5 类反例 100% 精准检出对应 `code`，干净样本 `smells.length === 0`，且 `matters.json` 正确关联联邦报告 | `tests/host/session-diagnose.spec.ts` | 无 |
| **AC-03** | 三档预设 + `matter` + `ephemeral` Prompt/Tool Schema 黄金快照（`TE-S2`） | Orchestration | 正例：当前 `cordis.patch.yml` + 种子；互补反例：故意越过 14,000 chars 预算或注入 dev-skill 标记 | 通过 `dsh-agent-loop-testkit` + `dsh-session-snapshot` 产出确定性快照；越预算或泄漏 dev-skill 必红 | `tests/host/prompt-and-schema-snapshot.spec.ts` | 无 |
| **AC-04** | 真实 DSH `AgentLoop` 回放与 24 模式故障注入（`TE-S2`） | Orchestration | 正例：多席子代理回流、Lite-IFC 审批、反投毒提案、`/routine`；反例：未消费完回放剧本、429/`stream_disconnect`/`stall` 故障 | 真实 `AgentLoop` + `ToolRuntime` + `SessionStore` 跑通，`replay.assertConsumed()` 拦未消费假绿，故障路径显式暴露 `first-attempt` 失败且无静默损坏 | `tests/host/real-loop-replay-and-chaos.spec.ts` | 无 |
| **AC-05** | 真实 DSH `SlotTestRuntime` + `RemoteMock` 槽位与 HMR 安全（`TE-S3`） | Orchestration | 正例：挂载 `src/client/` 槽位与模拟 Remote 响应；反例：dispose fiber 后校验零残留监听与槽位 | `SlotTestRuntime` 真实注册/渲染/卸载通过，不依赖手搓伪 `ClientContext` | `tests/client/slot-runtime-integration.spec.ts` | 无 |
| **AC-06** | 3–5 条冻结回放式 CDP 关键旅程，前后端双核验（`TE-S3`） | Orchestration | 无真实 API Key 隔离环境启动 Web + `installLlmReplay` + 锁时钟；覆盖多事项卡、右栏溯源、IFC 审批、Routine、结案归档 | 每条旅程同时断言 UI DOM 与磁盘持久化文件（`matters.json`/`USER.md`/`dispatches.json` 等），`consoleProblems=0`、`exceptions=0`、`replay.assertConsumed()` 通过 | `probes/cdp/` 旅程脚本 + `pnpm preflight` | 视觉观感仅在大改样式时抽检，本卡不以截图替代落盘断言 |
| **AC-07** | `checks/eval/cases/` 25 题声明式错题集与 `checks/eval/run.mjs` 隔离底座（`TE-S4`） | Deterministic logic + Orchestration | 正例：覆盖 6 簇核心行为契约，回放模式全量可跑；反例：未关缓存、多 suite `min(repeat)<3`、注释伪装 `# cache: false`、未锁 40 位 SHA、同家族 Judge | 配置体检门禁 100% 拦红全部反例；每个 `(case, trial)` 隔离于 `runtime/tmp/evals/`，零触碰 `~/.dsh` | `checks/eval/` + `tests/checks/` 负例单测 | 人工抽审 25 题是否忠实反映真实高管使用痛点 |
| **AC-08** | 评测器上岗自检 + 只读快照差分 `Rc/Rb/Mb` + 雷区 DAG（`TE-S4`） | Deterministic logic | 反例：空操作（No-op）、清空目标目录、删 `None` 键、L0 零写入任务（`T=0`）多建 1 个空 `deliverables/`、二次未确认写操作、露 `mtr-` ID | 空操作必判 FAIL、金解必判 PASS；清空目录与 L0 多写文件 `Mb > 0` 必红；触雷一律一票清零 | `tests/checks/` 评分器单测 | 无 |
| **AC-09** | 统计报表与迁移门禁（`pass@k` / `pass^k` / 条件 NFR / `first-attempt`）（`TE-S4`） | Deterministic logic | 正例：3 次复跑矩阵；反例：均分上涨但 1 条核心安全红线出现旧对新错、漏跑 `case_id`、`k > n`、重试掩盖首次失败超阈 | 精确无偏组合数计算 `pass@k`/`pass^k`；核心红线条件 NFR 一票拦截；`final - first_attempt` 超阈红灯 | `tests/checks/` 统计门禁单测 | 无 |
| **AC-10** | 1998 蜕变等价改写回归与离线校准评委诊断门禁（`TE-S5`） | Deterministic logic + Model behavior | 蜕变：核心路由 3–4 种改写 + `MR0` 基线；评委反例：零负例校准集、低 `Youden J`、`ΔJ=0` 但 `ΔTPR/ΔTNR` 反向漂移 `10pp`、提示词含 `10:1` 惩罚词 | 蜕变签名器捕获参数漂移；评委诊断门禁对全部反例返回 `REJECT_FALLBACK_HUMAN_OR_CODE`；提示词扫描拦截惩罚倍数词 | `checks/eval/` + `tests/checks/` 单测 | 任何主观维度 Rubric 的定义权与离线抽检结论归人 |
| **AC-11** | 实机真模型抽测或诚实 `BLOCKED` 记录（`TE-S5`） | Model behavior | 若 `.env.local` 配有可用 Key 则对核心子集跑 `repeat >= 3` 真模型实测并输出 `pass@k`/`pass^k`/`Rc`/`Rb`/`first-attempt`；若无 Key 则在回放全绿基础上显式输出 `BLOCKED` | 有 Key 时产出完整基线报告（落 `runtime/reports/evals/`，摘要记台账）；缺 Key 时绝不冒充 PASS | `pnpm eval` | 人类抽读首批失败 Trace 确认错因编码 |
| **AC-12** | 全仓边界、发包洁净与文档闭环（`TE-S5`） | Orchestration | 全仓验证 | `vendor/dsh` 洁净（Gate 5）、`cabinet-core` 零 DSH 依赖（Gate 1）、分发包 `dependencies`/`peerDependencies` 零新增测试包、`pnpm check && pnpm pack-parity && pnpm export-dist && pnpm release-smoke` 全绿；更新 `docs/`、沉淀 `notes/implemented/` 并双归档 | `pnpm check` + 发布验包命令 | 用户确认最终收口与归档 |

---

## 仍未取

- （`TE-S4/S5` 已在回放模式与离线负例全绿落地；后续具备可用 `DEEPSEEK_API_KEY` 时需执行 1 轮真实模型 `pnpm eval -- --mode live`，确认 `checks/eval/cases/` 25 题错因分布并决定周度 Trace 人工抽读 cadence）

## 关闭条件

- `TE-S1` 至 `TE-S5` 全部交付并在 `## 切片台账` 记录真证据与提交锚点；
- `AC-01` 至 `AC-12` 全部核验通过（含全部负例红测与 DSH 原生闭环实证）；
- 沉淀决定笔记 `notes/implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md` 并完成 `审查：` 记录；
- 本卡 `git mv` 归档至 `_backlog/_archive/settled_issues/`，同步将研究题 `261129-testing-harness-and-agent-eval-architecture` 整目录归档至 `_backlog/_archive/research/`，全仓 `pnpm check`、`pnpm pack-parity`、`pnpm export-dist`、`pnpm release-smoke` 全绿。
