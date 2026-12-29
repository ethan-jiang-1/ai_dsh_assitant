# Agent Note: 四平面 DSH-First 测试工程、冻结 CDP 旅程与 Opt-in Agent 行为评测

Status: implemented

## Problem

本仓在很长一段时间里有 16 条机械门禁与纯核单测，但真实运行链路上存在 5 个系统性盲区：

1. **跑器假绿**——`checks/test/lanes.ts` 的 `testCount()` 会把代码与正则里的 `.test(` 误计成用例，`checks/test/run.ts` 只检查文件数 `> 0`，因此放过 Vitest 实际执行 0 用例的空测试文件，也放过新增的 `.skip` / `.only`；
2. **宿主与客户端用重假件，脱离真实 DSH 运行时**——`tests/host/` 与 `tests/client/` 没用上游 `test-support` 原语，一旦 `AgentLoop`、`ToolRuntime`、`SlotRegistry` 或 `SessionStore` 契约变化，单测可能全绿而实机失灵；
3. **浏览器验证缺可重复关键旅程与双核验**——CDP 只有首屏与截图探针，缺少无真实 API Key 下可重复的多步骤用户旅程，也没有「UI DOM + 磁盘文件」双向断言；
4. **`diagnose-core` 滞后于 V5 架构**——缺 `shared/matters.json` 拓扑关联与 V5 串味/越权异味扫描；
5. **模型可见契约零自动化行为评测**——对 `cordis.patch.yml`、技能、深度分层、反问卷、三档安全与提示注入、无工具记忆巩固，都没有可复用的行为测尺，也没有附带损伤差分、Minefield、蜕变回归与校准评委的防抵消守卫。

## Decision

**跑器反假绿。** `checks/test/lanes.ts` 用 `stripNonCode` + `testDirectiveProblems` 解析真实代码并拦截 `.skip` / `.only` / 文件级抑制；`checks/test/run.ts` 以 `--reporter=json` 的 `evaluateVitestReport` 强制真实执行数 `> 0`、拒绝单文件空跑，并用 `--quiet` 静音背压。`release-smoke` 与测试跑器对齐同一套口径。

**真实运行时原语。** 仅在根 `devDependencies` 与 `tsconfig.test.json` 接入上游 `agent-loop-testkit`、`dsh-llm-replay`、`dsh-llm-mock-server`、`dsh-session-snapshot`、`dsh-client-test-runtime`、`dsh-remote-mock`——发布包（含 `src/core`）的 `dependencies`/`peerDependencies` 保持零测试依赖泄漏（门禁 12）。`tests/host/helpers/real-cabinet-harness.ts` 提供真实栈装配；`tests/host/prompt-and-schema-snapshot.spec.ts` 用三档 + `matter` + `ephemeral` 的黄金快照钉住冻结提示面（含长度预算与 decoy `AGENTS.md` 负例）；`tests/host/real-loop-replay-and-chaos.spec.ts` 用真实 `AgentLoop` 回放与 24 模式 HTTP/SSE 故障注入钉住投递与恢复；`tests/client/slot-runtime-integration.spec.ts` 用真实 `SlotRegistry` 钉住挂卸与 HMR 安全。

**冻结 CDP 旅程。** [`probes/cdp/webui-frozen-journeys.ts`](../../../probes/cdp/webui-frozen-journeys.ts)（`pnpm cdp:journeys`）固化无 Key 可回放的多步骤旅程，每条同时校验 UI DOM 与后端磁盘落盘。它借鉴的是上游 `apps/web/tests/scaffold.ts` 的驱动模式，而不是自造浏览器底座。

**Opt-in 行为评测。** 评测收口在 [`checks/eval/`](../../../checks/eval/README.md)（拒绝顶层 `evals/`），含 10+ 簇错题集 YAML（当前 55 条用例，统一走 `engine: cabinet-host`，原重复 `engine: sdk` 轨道已退役）、`suite.yaml`（`code_sha`、基于 [`checks/eval/lib/prompt-sha.ts`](../../../checks/eval/lib/prompt-sha.ts) 的确定性 64 位 SHA-256 `prompt_sha` 内容哈希、`dataset_sha` 三重钉死、`cache: false`、`repeat >= 3`、异源 judge）与 `run.ts`（`pnpm eval`，另配只读 `pnpm eval:sample` 渲染 `*.transcripts.jsonl` 抽验卡片）。底座复用真实 `AgentLoop`/`cabinet-host`/`cabinet-roster` 配 `session-snapshot`（`Rc/Rb/Mb`）、`session-stats`、`diagnose-core` 规则核，外加 Milestone DAG + Minefield 一票清零、上岗前 no-op FAIL / gold PASS 自检、`pass@k` / `pass^k` / `first-attempt` / 条件 NFR。单轨收口与内容哈希权衡见 [端到端共享路由契约、纯状态核下沉与内容哈希行为评测边界](../architecture/2026-12-29-shared-route-contracts-pure-kernels-and-eval-boundaries.md)。蜕变回归在 `checks/eval/lib/metamorphic.ts` 做结构化路由签名抽取与比较，为核心路由题配 `MR0` 语法微扰基线 + 语义等价改写；校准评委在 `checks/eval/lib/judge-calibration.ts` 做非 PR 阻断的诊断门禁（惩罚倍数词扫描、云网关前缀归一化异源校验、Agresti-Coull 95% CI、`UNKNOWN` 逃生率、零正负例 fail-closed、`ΔJ=0` 防抵消）。缺 `DEEPSEEK_API_KEY` 时 `--mode live` 如实返回 `BLOCKED`（exit 2），不记成通过。

## Alternatives considered

**把 `eval/` 放在仓库顶层**——否决。本仓契约规定门禁与只读验收住 `checks/`；与 `gates/`、`verify/`、`test/`、`release/` 并列能保住仓库根洁净，避免新增孤立顶层目录。

**绕开 `vendor/dsh` 打补丁，或引入外部重型 Eval 框架**——否决。打补丁违反只读铁律；重型框架会把评测底座变成第二个需要维护的产品。直接复用根 `devDependencies` 的上游能力，顺带把适配契约摸清楚。

**为 `dsh-session-stats` 深链未导出子路径**——否决。上游没有 `./projection` 子路径导出，深链内部文件会同时违反门禁 6b/12；改为传轻量 `sessionProjections.register` 适配器给官方根入口。

**让评测跑在 PR 阻塞车道上**——否决。行为评测的成本与波动不适合每次 PR；它保持 opt-in，校准评委诊断门禁也不阻塞 PR，只在有人真看时给信号。

## Consequences

测试地板从「文件存在」升级为「Vitest 真的跑了多少用例」，空跑与 `.skip` 不能再伪装绿；宿主与客户端证据落在真实运行时上，上游契约变化会更早暴露。评测给了模型可见契约一把可复用的尺子，且拒绝引入第二套评测产品。

代价是测试依赖集中在根 `devDependencies`（发布包必须持续证明零泄漏），CDP 旅程与评测都是慢车道，需要各自的 opt-in 与 CI 预算；黄金快照与提交转录会随提示面变化要求人工过目 diff。

## Adaptation contracts

**`CabinetHostService` 必须回落 `ctx.agentPresets.defaultId`。** 创建会话时若 `session.header.agentPreset` 缺省，硬回退 `'cabinet-general'` 会让配置为 `cabinet-sealed` 的 SDK/headless 会话漏挂 `cabinet_calc`；用 `defaultConfiguredPreset()` 读 `ctx.get('agentPresets')?.defaultId`。

**`dsh-session-snapshot` 的 `empty-directory` 迁出语义。** 空目录写入首个交付文件后，快照不再保留 `'empty-directory'` 而转为具体路径；差分器必须豁免「空目录 → 有子文件」，同时继续红灯捕获真正的清空目录、字面量 `'None'` 误删与 `T=0` 乱建 `deliverables/`。

**`extractModelFamily` 要先认厂商族再剥未知前缀。** 云网关 + 厂商双前缀（如 `bedrock/deepseek.v3-r1`）若先剥 `bedrock/` 再剥 `deepseek.` 会退化成 `'v3'`，绕过同家族检查。

## Testing

这一层本身就是测试基础设施：`checks/test/run.ts` 守真跑，`tests/host/` 与 `tests/client/` 守真实运行时契约，`probes/cdp/webui-frozen-journeys.ts` 守可见旅程，`checks/eval/run.ts` 守行为量表。`tests/checks/` 的门禁负例守住「每条门禁都真的会红」。
