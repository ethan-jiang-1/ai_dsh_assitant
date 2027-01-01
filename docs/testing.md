# 测试、Harness 与 Agent 评测宪法

> 本仓既是 TS/Cordis 插件仓库，也是有状态、多席位、带安全隔离红线的 AI Agent 应用。测试与评测坚持 **DSH-First、反假绿、三层切分**；判断型审查标准见 [`CODING_STANDARDS.md`](../CODING_STANDARDS.md)。

## 接手先看

| 确认目标 | 命令 |
|---|---|
| 干净 clone 就绪 | `pnpm ready`（只读查 `vendor/dsh` 产物与本包 `lib/`） |
| 类型检查 | `pnpm typecheck`（先 `pnpm build`；缺 `lib/*.d.ts` 即红） |
| 收尾地板 / CI 地板 | `pnpm check` / `pnpm check:ci` |
| 单文件红绿快道 | `pnpm tdd <filter>`（三档快道 `core-fast` / `client-fast` / `host-fast`，消费已构建 `vendor/dsh` `lib/` 并校验戳记，支持 `--from-source` 回退） |
| 运行态排障 | `pnpm diagnose` / `pnpm diagnose --live` |

完整命令表见 [`reference/commands.md`](reference/commands.md)。

---

## 一、五条质量宪法

1. **DSH-First 测试底座（不重复造轮子，不装重型 Eval 包）**
   - 直接复用 `vendor/dsh/` 公开测试与观测原语（`dsh-agent-loop-testkit`、`dsh-llm-replay`、`dsh-llm-mock-server`、`dsh-session-snapshot`、`dsh-sdk-client`、`dsh-client-test-runtime`、`dsh-remote-mock` 等；仅进根 `devDependencies`，绝不碰 `vendor/dsh/`）。
   - **除下一行明确标注的 host fast harness typed contract stub 外，只 Mock 昂贵/非确定性边界（LLM、外网、时钟）**；其余走真实 `AgentLoop`、`ToolRuntime`、`SessionStore`、`WebServer` / `ClientConnection` / `ScheduleService` / `SlotRegistry` 与 built `lib/`；`dsh-llm-replay` 必调 `assertConsumed()`。
   - 快测用 `tests/host/helpers/real-cabinet-harness.ts`：`sessionController` / `sessionQuery` 是 typed contract stub，只用于 host 逻辑层；**不要把它称为真控制器证明**。真实 `SessionController` / SQLite `sessionQuery` / `WorkspaceRegistry` / `ScheduleService` 接缝由 `tests/host/cabinet-real-controller-seams.spec.ts`、`seat-routes.spec.ts`、`inbox-memory-routes.spec.ts` 经 `bootRealWebStack` 覆盖。
   - 禁引 `promptfoo`、`deepeval`、`ragas`、`inspect_ai` 等重型框架；插件按 §五 五级台阶交付。

2. **反假绿，验世界终态**
   - 跑器强制核验用例数 `> 0` 与 `set -o pipefail`，非 `live` 车道禁新增 `.skip`/`.only`；**拒绝行覆盖率 KPI 与私域脆 Mock**。
   - 后端/工具变更独立重读磁盘并核验未涉文件未改；浏览器 E2E 同验 DOM 与磁盘落盘（UI 确认页 ≠ 持久化）。

3. **AI 三层确定性切分（每层只认自己的门）**
   - **Layer 1 · 确定性逻辑**（纯核、解析、Schema、状态机、Lite-IFC、核验）→ Seam-First TDD（`tests/core/`、`tests/host/`、`tests/composition/`）+ `pnpm verify` 静态门禁（0 LLM，PR 必跑）。
   - **Layer 2 · 编排接线**（插件装载、工具注册、路由与 RMW `409`、真壳槽位、多轮不动点转录、冻结浏览器旅程 J1–J12 与 `walk:dirty` 脏态几何不变量）→ `RealCabinetHarness` / `dsh-llm-replay` / `cdp:journeys` / `walk:dirty`（0 LLM，PR 必跑；**只证明接线与壳层不断链，绝不替代模型行为验收**）。
   - **Layer 3 · 模型概率行为**（路由/分流、工具选择、记忆巩固、DREAM 整理、技能提案）→ 封装在 SDK 风格具名 LLM Seam 远侧，走 [`checks/eval/`](../checks/eval/README.md) Opt-in 行为评测。模型行为的 What 真源是 [`contracts/agent-behavior.md`](contracts/agent-behavior.md)（条款 `AB-n`，被 eval 用例 `clause` 引用）。修改提示词、技能、路由、记忆巩固或 DREAM 时，**必须交付真模型 `--mode live` 一手回归记录与 5 分钟人工抽验（[`checks/eval/human-sampling-checklist.md`](../checks/eval/human-sampling-checklist.md)）**；缺 Key 一律显式声明 `BLOCKED` 并交一键可跑命令由人实跑，**严禁用 `--mode replay` 或刷 `suite.yaml` pin 冒充通过**。

4. **生产 Agent 评测硬底盘（防尺子撒谎）**
   - **先测尺子再测模型**：No-op 必 FAIL、金解必 PASS；每条 `(case, trial)` 物理隔离 `DSH_HOME` 与工作区，关闭缓存，钉死 `model_id` / `code_sha` / `prompt_sha`（[`checks/eval/lib/prompt-sha.ts`](../checks/eval/lib/prompt-sha.ts) 计算模型可见资产 64 位 SHA-256 确定性内容哈希） / `dataset_sha`；统一经 `engine: cabinet-host` 运行（支持 `--clause <AB-n[,...]>` 分级 live 回归），并经只读 `pnpm eval:sample` 从 `*.transcripts.jsonl` 渲染 5 分钟人工抽验卡片。`acceptance` 六键为闭集必填；模型可见 prompt 不得含 `response_includes` 目标字面量，合法输入用 `prompt_expected_literals` 显式登记。
   - **副作用与过程防线**：基于 `dsh-session-snapshot` 拆报正向完成率 `Rc` 与附带损伤 `Rb`/`Mb`（零写任务要求 `Mb == 0`）；Milestone + 雷区一票清零；核心入口跑蜕变等价改写（扣除 `MR0` flaky）；并报 `first-attempt` 与 `final`。
   - **稳态与评委克制**：关键行为 `repeat >= 3`，并报 `pass@k`、`pass^k` 与单实例负翻转（NFR）；能下沉代码断言的绝不交给 LLM-as-a-Judge，评委只作离线校准建议（`blockingPrAllowed: false`）。

5. **减法先行、人工看 Trace 与探索下沉**
   - 评测题库优先从真实失败 Trace 冷启动（配合 `pnpm diagnose`），不空想合成题。
   - **切片前探索（流程建议，非硬门）**：重要 UX/跨面切片收口前在 `runtime/e2e/` 做限时探索；发现先记 `BUG-NNN`（`source: e2e`），再按五级台阶下沉为确定性单测 / 矩阵 / CDP 绊线 / Eval 用例。
   - **换代拆脚手架**：模型大版本升级后做定向非劣效消融（细则见 `checks/eval/README.md`），删除已被原生吸收的提示词拐杖；`--mode replay` 仅验接线，绝非消融证据。

### 测试数据边界：`runtime/harness-home` 归用户，测试只住 `runtime/e2e/`

- 人工 Web 验收：`pnpm e2e:ui`；headless 探针：`pnpm e2e:dsh --profile dev-task "<probe>"`；自动化 CDP 旅程：`runtime/e2e/runs/`（成功即删、失败保留现场）；清理走 `pnpm e2e:clean`。
- 凭据由入口从 dev home 只读解析并以 `0600` 副本 stage；`ASSISTANT_SESSION_CWD` 不隔离 `cabinet/` 与 `sessions/`，不能充当测试隔离。理由见 [E2E 测试世界隔离](../notes/implemented/testing/2026-12-16-e2e-test-world-isolation.md)。

---

## 二、测试分层与车道（`checks/test/run.ts`）

| 路径 | Lane | 台阶 | 职责 | 命令 |
|---|---|---|---|---|
| `tests/core/*.spec.ts` | `spec` | 2 | 纯核单测与对抗语料矩阵 | `pnpm test:spec` |
| `tests/host/*.spec.ts` | `spec` | 2–5 | 宿主、真 HTTP/RMW `409`、协调器矩阵、SDK 风格 LLM Seam 近侧单测、真实 `boot()` 组合与多轮场景转录（[`tests/fixtures/scenarios/`](../tests/fixtures/scenarios/)） | `pnpm test:spec` |
| `tests/client/*.spec.ts` | `spec` | 2–4 | 槽位组件、built `lib/client/index.js` + `SlotTestRuntime` + `RemoteMock` 真壳组装 | `pnpm test:spec` |
| `tests/composition/*` · `tests/core/*.e2e.ts` | `spec`/`e2e` | 1·4 | 裸 Node ESM 导入 built `lib/`、`Loader.unwrapExports` 导出守卫与 Schema 投影 | `pnpm test:e2e` |
| `tests/checks/*.test.ts` | `checks` | 负控 | 16 项门禁先红后绿负例、跑器防空跑、保护地板与 Lint 指纹 | `pnpm test:checks` |
| `probes/cdp/webui-frozen-journeys.ts` | `cdp` | 4–5 | J1–J12 冻结浏览器旅程（`/dsh/` 反代、WS 断流恢复、零 `approval/asked` 断言；CI 阻塞门） | `pnpm cdp:journeys` |
| `probes/cdp/webui-ux-walk.ts --dirty-seed` | `cdp` | 4 | 脏态隔离全屏走查 + 5 视口几何/拖拽/焦点环不变量（含英文暗色；CI 阻塞门） | `pnpm walk:dirty` |
| `tests/live/*.live.e2e.ts` | `live` | 4–5 | 真模型冒烟（缺凭据先打结构化 `BLOCKED` JSON + 一键命令，再按 live 车道 `SKIP`，不混绿；定时载体 `.github/workflows/e2e.yml`） | `pnpm test` |
| `checks/release/{release-smoke,dist-freshness}.ts` | 发版 | 4 | `pnpm pack` 干净 profile 安装激活 + tarball 侧车哈希校核 | `pnpm release-smoke` |
| `checks/eval/run.ts` | `eval` | — | Opt-in Layer 3 行为评测、蜕变回归与 `--mode live` 证据（详情见 [`checks/eval/README.md`](../checks/eval/README.md)） | `pnpm eval` |

---

## 三、改动面 → 推荐可信证据速查（流程提醒，非硬门）

| 改动面 | 推荐命令 | 补充要求 |
|---|---|---|
| `src/core/**` | `pnpm typecheck && pnpm build && pnpm test:spec` | 补边界/反例单测 |
| `src/host/**` | `pnpm typecheck && pnpm build && pnpm test && pnpm verify` | 涉 Prompt/工具/路由/IFC 补回放或金样 |
| `src/client/**` | `pnpm check:ui` | 过 `client-ui-contribution` 六刀检查 |
| `patches/` / `presets/` / `packs/` / LLM Seam | `pnpm verify` + Prompt/Tool 金样 + `pnpm eval -- --mode replay --metamorphic` | **模型行为面须补 `--mode live` + 人工抽验**（缺 Key 显式 `BLOCKED`） |
| `checks/` / `tools/` / `probes/` | `pnpm typecheck && pnpm test:checks && pnpm verify` | 新门禁必配 `tests/checks/` 负例红测 |
| `docs/` / `notes/` | `pnpm verify` | 保持链接、路径与生命周期一致 |
| 发包前地板 | `pnpm check:ci` → `pnpm export-dist` → `pnpm e2e:release` | 全部真绿，阻塞项如实报 |

---

## 四、开发运行态分叉（`built` vs `tsx`）

`tools/dev/dsh.ts` 默认走已构建 `vendor/dsh/apps/cli/lib/bin.js`（比对 `runtime/state/vendor-artifacts.stamp.json`）；缺产物、SHA 不符或设 `ASSISTANT_DSH_FROM_SOURCE=1` 时静默回落 `tsx` 源码模式（会掩盖构建缺陷）。验证真实 `built` 态前先跑 `bash tools/dev/prepare.sh`，或直接跑 `pnpm test:e2e` / `pnpm release-smoke`。

---

## 五、插件测试五级台阶（DSH 政策投影）

| 台阶 | 抓什么失败 | 本仓最小形态 |
|---|---|---|
| **1 导出形态守卫** | `default` 覆盖命名空间、`inject` 丢失 | 门禁 2 禁 `export default` + `v2-bundle.spec.ts` `Loader.unwrapExports` round-trip |
| **2 行为 spec** | 逻辑、边界、错误路径、竞态 | 真依赖 + 仅 mock LLM/网络/时钟 + `assertConsumed()` + 断言落盘与 session log |
| **3 注册生命周期** | HMR `dispose()` 残留、误删原生贡献 | 注册 → 断言存在 → `dispose()` → 断言移除且原生 built-in 未受损 |
| **4 REAL composition** | 真实 Loader / patch 组合失效 | 进程内真 profile `boot()`；子进程走 `release-smoke`；浏览器走 `cdp:journeys` |
| **5 组装转录** | schema/prompt/多轮结果漂移 | 单轮金样（`prompt-snapshots/`）+ 多轮归一化不动点（`scenarios/`，`DSH_SNAPSHOT=replay` 只读） |

**提交与修好纪律（细则见 [`CODING_STANDARDS.md`](../CODING_STANDARDS.md) 与 `commit-adversarial-review`）**：
- **三轴 + 相反证据 + 升维**：`## 修好定义` 须逐条回答值域、表示、时序、相反证据与「为什么更高一层行不通」（`M7`/`M9` 不得豁免时序）；元测试须见过红且判据独立于被测实现清单；基线豁免逐条写理由。
- **构造防呆**：SSOT 单源、编译期穷尽、Fail-Closed + 单遍归一化、不变量优先。
- **测试资产纪律**：禁按轮次堆叠 `roundN-*` 文件或以 `BUG-` 开头的 `it()` 标题（`asset-discipline` 棘轮冻结）。
- **高危面 fresh-context 对抗复核**：触及安全/IFC、知识、核验、状态协调器、`host-fs-gateway`、跨表面状态或 P0/P1 修复时，提交前运行 [`commit-adversarial-review`](../.agents/skills/commit-adversarial-review/SKILL.md) 4 枪证伪并附 `Adversarial-Review:` trailer（`src/` 与 `tests/` 同改附 `Contract:`，≥3 个代码文件附 `Card:`；`install-hooks` 的 `commit-msg` 在提交时先校验同一组 trailer，ratchet 基线仍由 `commit-evidence` 在 pre-push/CI 校验）。
- **E2E 下沉优先**：能落 core/host/client/in-process boot 的断言不留在 CDP；冷启动前走 `waitForAppInteractive()`；页面挂四条零（无 4xx/5xx、无未捕获异常、无未处理 Promise、无 console 报错）；`source: e2e` 连续两轮无真 bug 或误报过半即停。

---

## 六、按插件类型选级

| 本仓面 | 必选台阶 | 典型载体 |
|---|---|---|
| `cabinet-host`（`src/index.ts`） | 1–5 | `v2-bundle` · `real-loop-replay-and-chaos` · `hmr-safety` · `cabinet-composition` · `prompt-and-schema-snapshot` / `scenario-transcript` |
| `cabinet-roster`（`src/roster.ts`） | 1–4 | 门禁 2 · `cabinet-routes-real-http` · `hmr-safety` · `slot-runtime-integration` · `cdp:journeys` |
| 客户端半边（`src/client/`） | 2–4 | `slot-runtime-integration` · `assembled-web-boot` · `cdp:journeys` · `walk:dirty` |
| `patches/*.patch.yml` | 4 + 静态门 | 门禁 3 / 4 / 8 · `cdp:journeys` · `release-smoke` |
| `src/core` | 2 | `tests/core/*.spec.ts` |

---

## 七、跳过、负控、flake 与 mock 白名单

- **跳过 ≠ 通过**：非 `live` 车道 `skipped > 0` / `todo > 0` 即 fail；`live` 缺 Key 显式打印 `SKIP`；`BLOCKED`（缺 Key/Chrome）绝不混入绿名单。
- **负控是义务**：新门禁必在 `tests/checks/` 配先红后绿负例（逐 core 地板见 `protection-floor.test.ts`）。
- **金样三模式**：CI 钉死 `DSH_SNAPSHOT=replay` 只读；本地刷新须显式 `--allow-snapshot-refresh` 且人工逐条过目 diff。
- **flake 诊断只读**：默认 `retry=0`；`node checks/test/run.ts --repeat N [--shuffle]` 仅作诊断，不放松门禁；失败保留 Vitest JSON 报告与 CDP 证据 artifact。
- **mock 白名单**：只 mock LLM、外网、时钟；全仓 `tests/` 机械禁止 `FakeAgent` 与私域 `ctx.provide` 假注入（门禁 2 AST 检查）。`as-never` 基线只降不升。
- **共享宿主机 CPU 预算与让路**（单一事实源 [`checks/test/cpu-budget.ts`](../checks/test/cpu-budget.ts)）：Vitest 默认 `maxWorkers = max(1, min(2, floor(cores/2)))`，`typecheck` 封顶 2 并发，`oxlint`/`jscpd` 与测试/门禁/CDP 均设 `PRIORITY_BELOW_NORMAL`（交互式 `pnpm start`/`dsh`/`e2e:ui` 不降权）；支持 `ASSISTANT_TEST_WORKERS` / `ASSISTANT_TYPECHECK_WORKERS` / `ASSISTANT_TOOL_WORKERS` / `ASSISTANT_TEST_NICE` 覆写。

---

## 八、有意分歧登记

| DSH 做法 | 本仓立场 | 理由 |
|---|---|---|
| per-file 100% 覆盖率门 | 拒覆盖率 KPI，只出报告 | 宪法第 2 条 |
| e2e `retry 2` | 全层禁 retry | 反假绿；靠 `repeat >= 3` 报稳态 |
| `skipIf(!key)` 保 CI 绿 | 非 `live` 车道跳过即红，`live` 显式单列 | 跳过必须可见 |
| `dsh-loader-smoke` | 不接入 | 本仓无 example bin，由 `release-smoke` / `cdp:journeys` 承担 |
| benchmarks 性能门 | 不做 | 无热路径性能门需求 |
| 8 份 vitest 配置 | `pnpm test` 单根配置 + `checks/test/lanes.ts`（仅 `pnpm tdd` 另设 `core`/`client`/`host-fast` 开发快道） | 本仓规模；全量车道语法更严，开发快道不改全量验收面 |

---

## 九、关键决策与已否决路线（唯一正本在 `notes/`）

- **测试与评测决策正本**：[端到端共享路由契约、纯状态核下沉与内容哈希行为评测边界](../notes/implemented/architecture/2026-12-29-shared-route-contracts-pure-kernels-and-eval-boundaries.md) · [共享宿主机 CPU 预算与进程优先级让路](../notes/implemented/testing/2026-12-24-shared-host-cpu-budget-and-priority-yielding.md) · [错误类别注册表与类级棘轮：把七轮复发的缺陷类别变成机械记忆](../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md) · [提交时质量前移：构造性防错、域内不变量套件与分级对抗复核](../notes/implemented/testing/2026-12-21-quality-at-commit-constructive-invariants-and-adversarial-review.md) · [双系统运行态熔断护栏与研发态 Harness 硬化](../notes/implemented/architecture/2026-12-14-runtime-circuit-breakers-and-harness-hardening.md) · [四平面 DSH-First 测试工程与 Opt-in 评测](../notes/implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md) · [插件测试五级台阶内化](../notes/implemented/testing/2026-11-30-dsh-test-ladder-adoption.md) · [提交的多轮会话转录归一化不动点](../notes/implemented/testing/2026-11-30-committed-scenario-transcripts.md) · [薄宿主单责协调、结构防呆与真接缝验证转向](../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) · [CI 环境前置断言、按钉位缓存与收尾去重](../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md)
- **已否决禁区（重提前先读重启条件）**：[重型外部 Eval 框架 / 行覆盖 KPI 与 CI retry / 在线浏览器与未校准 VLM 进 PR 阻断门](../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) · [为缩短套件墙钟拆出探针表车道](../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md) · [机械剥离源码 BUG-NNN 注释 / 注释混入高危复核 / 未消融删运行态提示词 / 同模型辩论当有效门票](../notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md) · [日常跟踪安装手册（Gate 11d）、全量 `src/host/` 刷 eval pin 与强制 `Class-Premise:` 仪式](../notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md)。
