# Agent Note: 内化 DSH 插件测试五级台阶，并把规则放进唯一的家

Status: implemented

## Problem

本仓是 DSH 插件开发仓。对照上游反复敲打成熟的测试策略（钉住的 `vendor/dsh` 原文 `vendor/dsh/docs/testing.md`、`vendor/dsh/packages/AGENTS.md`、`vendor/dsh/packages/test-support/*`），本仓在「用什么原语测」上已经是 DSH-First——`agent-loop-testkit`、`llm-replay` 的 `assertConsumed()`、`llm-mock-server` 故障注入、`session-snapshot` 规范化器、`client-test-runtime` 与 `remote-mock` 都已接入，车道语法与防空跑甚至比上游更严。真正的缺口在「**从哪个入口测**」与「**规则写没写下来**」：

1. 导出形态守卫 0 处，且两个 function 插件入口同时带 named 与 `export default`（上游明令禁止）；
2. REAL composition 缺位——harness 手挂插件，生产走的裸包名解析、`unwrapExports`、默认 config 推导在 PR 车道零覆盖；
3. HMR-safety 只有 2 处（上游 67 处）；
4. 组装转录只有 prompt/schema 金样，无会话日志金样，刷新开关是私有环境变量且无 diff 审查纪律；
5. 无 with-key 层，浏览器旅程不进 CI；
6. 规则层缺位——五级台阶、跳过语义、负控义务没写进任何「家」，今后加测试资产无章可循。

## Decision

**一个事实一个家。** 五级台阶不新增一份并列的测试文档，而是照上游的五层归属落进既有骨架：

| 层 | 落点 | 内容 |
|---|---|---|
| 政策 | `docs/testing.md` §五–§八 | 五级台阶表（抓什么失败 / 本仓最小形态 / 反例）、按插件类型选级、跳过≠通过 + 负控义务 + 验世界 + mock 白名单、与上游的六条有意分歧；§二车道表增「台阶」列与 `live` / `release-smoke` 行 |
| 常备指令 | 根 `AGENTS.md` 规则 4/5、包 `AGENTS.md` | 台阶指针 + 技能加载 + hand-built 不算组装证据 + 禁 `export default` |
| 写测试技能 | [`.agents/skills/test-asset-ladder/`](../../../.agents/skills/test-asset-ladder/SKILL.md) | 五问自检 → 台阶↔车道↔本仓/上游样板对照表 → harness 规则 → 台阶 3/4/5 模式 → PR 证据账本 → 禁止清单 |
| 机械门禁 | 门禁 2（折进，不新开第 17 条） | 从 `package.json#exports` 推导 Node 入口，要求具名 `name`/`inject`/`apply`、拒绝 `export default` 与 `export { x as default }` |
| 决策理由 | 本 note | 采纳了什么、否决了什么、还剩什么 |

**证据层按台阶补齐。** 导出守卫先红后绿（红时精准列出两处 default），删掉 default 后由 `v2-bundle.spec.ts` 对 built `lib/` 做 `Loader.unwrapExports` round-trip，`built-esm.e2e.mjs` 在裸 Node 里断言 `'default' in mod === false`。HMR-safety 在真栈上 dispose host fiber，验证 `cabinetHost`/`cabinetBrain`/`cabinet:*` 工具/`cabinet:brain` prompt 段/`cabinet-diagnostics` 命令全部消失而原生 built-in 留存，并把 hard guard 的消失做成行为证据（同一读机密文件从拒绝变为可读）。REAL composition 用 `dsh-app-boot` 的 `boot()` + test-only `cordis.yml` + **真 `cordis.patch.yml`**，按裸包名解析到 built `lib/`。组装转录为每个面加 `<surface>.session-log.expected.jsonl`，用 `normalizeSessionLog` + 去 `time` + `{{timestamp}}` token 吸收 wall clock，开关统一为上游的 `DSH_SNAPSHOT=replay|refresh`（CI 钉 `replay`，未知值 fail loud，旧变量保留为别名）。with-key 车道落 `tests/live/*.live.e2e.ts`（`describe.skipIf`），跑真 `deepseek-official` 并核世界（助手消息 + 磁盘会话日志 + 计量），跑器对该车道允许 skip-only 但打印 SKIP 明细。服务契约在真栈（真 `Context`/`ToolRuntime`/`SessionStore`/`AgentPresetRegistry`/`AgentLoop`，仅模型回放）上先行复证两条最易复发的契约：`relocateDeskDir` 的全席位重绑 + 一次 manifest revision，与 `syncSeatPresetOrRotate` 的已启动席位轮转。

## Alternatives considered

**新开第 17 条门禁 vs 折进门禁 2**——选折进。门禁 2 本就是跨版本护栏的源码扫描，加一条导出形态检查不动「精兵门禁」的计数叙事，也不新增门禁编号。

**REAL composition 用子进程 `runLoaderSmoke` vs 进程内 `boot()`**——选 `boot()`。秒级、可断内部状态；子进程面已由 `release-smoke` 与浏览器旅程承担。`dsh-loader-smoke` 面向 example bin，本仓无 bin，不接入。

**拆 `process-bound` 独立 vitest project**——否决。跑器的反假绿底座依赖根级 `--reporter=json` + `outputFile` 的真实执行数，拆 project 要额外做 per-project 报告合并；上游拆 project 的首要理由也是清单归属而非隔离。

**把 `cabinet-host-and-roster.spec.ts` 全量去 mock**——**当年收窄，后续已全面完成清零**。2026-11-30 当次先将文件头注记为 rung 2 单元级证据并收窄风险；随后在 2026-12-03 彻底完成去 mock（见 [`2026-12-03-anti-drift-guardrails.md`](../process/2026-12-03-anti-drift-guardrails.md)），全部宿主机测试均已迁至 `createRealCabinetHarness` / `mountAgentLoopTestDependencies` + 真实 `Agent`，且 `FakeAgent` 与 `ctx.provide('tools'|'agents'|'systemPrompt', fake)` 现已由门禁 2 机械禁用。

**CDP 旅程进 CI 直接阻塞**——先观察后阻塞。探针 `submitComposerPrompt()` 的单发假设在原生 Lexical 编辑器上会因焦点丢失静默 no-op；改成可验证重试循环（核对焦点 → 落字校验 + `execCommand` 兜底 → 只在按钮可用时点击 → 核对草稿已释放）并连跑见绿后，才翻成阻塞门。

## Consequences

五级台阶有了唯一归属：政策在 `docs/testing.md`，常备指令在两份 `AGENTS.md`，操作细节在技能里，机械地板在门禁 2，理由在这里——加一个测试资产时不必再问「这算不算台阶 4」。

代价是 `tests/checks/v2-gates.test.mjs` 要为每条新断言补负例（门禁必须真的会红），且快照与转录在提示面变化时要人工过目刷新；`DSH_SNAPSHOT` 成为文档与 CI 的主开关（旧私有变量仅保留过渡别名，不另造新入口）。

## Testing

台阶 1 由门禁 2 与 `built-esm.e2e.mjs` 守；台阶 2 由 `tests/core/` 与 `tests/host/` 的行为 spec 守；台阶 3 由 `cabinet-host-hmr-safety.spec.ts` 守；台阶 4 由 `cabinet-composition.spec.ts` 的 `boot()` 组合守；台阶 5 由 prompt/schema 金样与 `scenario-transcript.spec.ts` 的会话日志金样守。`tests/checks/test-runner.test.mjs` 钉住跑器的真实执行数与防空跑。
