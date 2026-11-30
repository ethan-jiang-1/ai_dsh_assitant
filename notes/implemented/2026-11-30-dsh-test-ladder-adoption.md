# DSH 插件测试五级台阶的内化与其后的证据补齐

日期：2026-11-30 · 状态：**implemented** · 收口卡：[261130-dsh-test-ladder-adoption-and-gap-closure.md](../../_backlog/_archive/settled_issues/261130-dsh-test-ladder-adoption-and-gap-closure.md)

## 问题与动机

本仓是 DSH 插件开发仓。对照 DSH 反复敲打成熟的测试策略（`_digested/test-strategy` 16 篇 + 钉住的 `vendor/dsh` 原文 `docs/testing.md`、`packages/AGENTS.md`、`packages/test-support/*`），本仓在「用什么原语测」上已经是 DSH-First——`agent-loop-testkit`、`llm-replay` 的 `assertConsumed()`、`llm-mock-server` 故障注入、`session-snapshot` 规范化器、`client-test-runtime` 与 `remote-mock` 都已接入，车道语法与防空跑甚至比 DSH 更严。真正的缺口在「**从哪个入口测**」与「**规则写没写下来**」：

1. 导出形态守卫 0 处，且两个 function 插件入口同时带 named 与 `export default`（DSH 明令禁止）；
2. REAL composition 缺位——harness 手挂插件，生产走的裸包名解析、`unwrapExports`、默认 config 推导在 PR 车道零覆盖；
3. HMR-safety 只有 2 处（DSH 67 处）；
4. 组装转录只有 prompt/schema 金样，无会话日志金样，刷新开关是私有环境变量且无 diff 审查纪律；
5. 无 with-key 层，浏览器旅程不进 CI；
6. 规则层缺位——五级台阶、跳过语义、负控义务没写进任何「家」，今后加测试资产无章可循。

## 已落地决定

**规则归属链照 DSH 06 篇五层落（一个事实一个家）**，而非新增一份并列的测试文档：

| 层 | 落点 | 内容 |
|---|---|---|
| 政策 | `docs/testing.md` §五–§八 | 五级台阶表（抓什么失败 / 本仓最小形态 / 反例）、按插件类型选级、跳过≠通过 + 负控义务 + 验世界 + mock 白名单、与 DSH 的六条有意分歧；§二车道表增「台阶」列与 `live` / `release-smoke` 行 |
| 常备指令 | 根 `AGENTS.md` 规则 4/5、包 `AGENTS.md` 第 5/8 条 | 台阶指针 + 技能加载 + hand-built 不算组装证据 + 禁 `export default`；护栏计数 4 → 5 |
| 写测试技能 | `.agents/skills/test-asset-ladder/SKILL.md` | 五问自检 → 台阶↔车道↔本仓/`vendor/dsh` 样板对照表 → harness 规则 → 台阶 3/4/5 模式 → PR 证据账本 → 禁止清单 |
| 机械门禁 | 门禁 2（折进，不新开 17） | 从 `package.json#exports` 推导 Node 入口，要求具名 `name`/`inject`/`apply`、拒绝 `export default` 与 `export { x as default }` |
| 决策理由 | 本 note | 采纳了什么、否决了什么、还剩什么 |

**证据层同步补齐**（每条都先见过红）：

- **TL-S1 导出守卫**：门禁先红后绿（红时精准列出两处 default）；删两处 default；`v2-bundle.spec.ts` 对 built `lib/` 做 `Loader.unwrapExports` round-trip；`built-esm.e2e.mjs` 在裸 Node 里断言 `'default' in mod === false`。
- **TL-S3 HMR-safety**：`cabinet-host-hmr-safety.spec.ts` 在真栈（真 `ToolRuntime`/`SystemPrompt`/`CommandRuntime`）上 dispose host fiber → `cabinetHost`/`cabinetBrain`/`cabinet:*` 工具/`cabinet:brain` prompt 段/`cabinet-diagnostics` 命令全部消失、原生 built-in 留存，并把 hard guard 的消失做成**行为证据**（同一读机密文件从拒绝变为可读）。负控：把 `installVerifyTools` 清理改成 no-op → 红。
- **TL-S4 REAL composition**：`cabinet-composition.spec.ts` 用 `dsh-app-boot` 的 `boot()` + test-only `cordis.yml` + **真 `cordis.patch.yml`**，按裸包名解析到 built `lib/`；证明发布出口、`DSH_HOME` 默认 config 推导、三档 id 与 `defaultId`、`cabinet-roster` 的 headless 缺席。负控：同组合去掉 patch → 无服务、无工具。
- **TL-S5 组装转录**：5 面各加 `<surface>.session-log.expected.jsonl`，`normalizeSessionLog` + 去 `time` + `{{timestamp}}` token 吸收 wall clock（refresh 连跑两次字节相同）；开关改为 DSH 的 `DSH_SNAPSHOT=replay|refresh`（CI 钉 `replay`，未知值 fail loud，旧变量保留为别名）。
- **TL-S7 with-key 车道**：`live` lane（`tests/live/*.live.e2e.ts`，`describe.skipIf`），跑真 `deepseek-official` 并核世界（助手消息 + 磁盘会话日志 + 计量）；跑器对该 lane 允许 skip-only，**但打印 SKIP 明细**；`e2e.yml` 在可信事件缺 secret 时 preflight 硬失败，fork/Dependabot 在 job 条件层跳过。
- **TL-S6b 先行片**：`cabinet-service-contracts.spec.ts` 在真栈（真 `Context`/`ToolRuntime`/`SessionStore`/`AgentPresetRegistry`/`AgentLoop`，仅模型回放）复证两条最易复发的服务契约——`relocateDeskDir` 的「全席位重绑 + **一次** manifest revision + 新 `.cabinet-desk` + 工作区指向新 desk」（BUG-079）与 `syncSeatPresetOrRotate` 的「已启动席位轮转到新会话」（BUG-083）；旧替身套件保留为 service 单元级证据并在文件头写明边界。
- **TL-S9 进程隔离显式化**：`pool: 'forks'` + `isolate: true` + `fileParallelism: true` 写进 `vitest.config.ts` 并附理由，`tests/checks/test-runner.test.mjs` 钉死两行防大版本漂移。

## 真实比较过的选择

- **门禁归属**：折进门禁 2 vs 新开 17 —— 选折进：门禁 2 本就是 DSH 跨版本护栏的源码扫描，加一条不动 5 处「16 条」计数。
- **REAL composition 形态**：子进程 `runLoaderSmoke` vs 进程内 `boot()` —— 选 `boot()`：秒级、可断内部状态；子进程面已由 `release-smoke`（发版地板）与浏览器旅程承担。`dsh-loader-smoke` 面向 example bin，本仓无 bin，故**不接入**，并从宪法第 1 条删掉这处幻引用。
- **`process-bound` 独立 project**：否决。跑器的反假绿底座依赖根级 `--reporter=json` + `outputFile` 的真实执行数，拆 project 要额外做 per-project 报告合并；DSH 拆 project 的首要理由也是清单归属而非隔离。
- **`cabinet-host-and-roster.spec.ts` 全量去 Mock（TL-S6）**：**收窄**。该文件 13 条契约回归（BUG-079/081/083…）用 `FakeAgent` + 服务替身钉服务契约，重写为真栈是 1900 行级的重写，风险高于收益；改为在文件头写明它是 **rung 2 单元级**证据、列出替身与它证明不了什么，并指向真栈证据（TL-S3/TL-S4/回放/快照/发版/浏览器）。去 Mock 的完整重写登记为 TL-S6b。
- **CDP 旅程进 CI**：接入，但是**观察性 gate**（`continue-on-error` + outcome 报告 + `::warning`）。原因见下。

## 验证（实跑）

- `pnpm typecheck` 0 错；`pnpm test`（checks 45 / spec 115 / e2e 1）；`pnpm verify` 17/17；`git -C vendor/dsh status --porcelain` 空。
- 负控逐一记在收口卡 `## 切片台账`：门禁 2 红、`verify:tools` 清理 no-op 红、改一字 prompt 红、无 patch 组合无服务无工具。
- **`cdp:journeys` 的既存红已修**：J1 超时的根因是探针 `submitComposerPrompt()` 的单发假设——原生 composer 是 Lexical contenteditable，焦点在视图切换中可能丢失、发送按钮随编辑器 state 才可用，旧助手一次点击 + 一次 `insertText` + 一次提交，任何竞态都会静默 no-op 再空等卡片。改为可验证重试循环（核对焦点 → 落字校验 + `execCommand` 兜底 → 只在按钮可用时点击 → 核对草稿已释放），并在预算耗尽时抛 `composer submit never took …`。连跑两次 5/5 全绿、负控见红后，CI 的观察性 gate 已翻成**阻塞门**（缺陷卡 `BUG-094` 归档 `已修`）。
- `tests/live` 因无 `DEEPSEEK_API_KEY` 自跳，如实记 SKIP 而非通过；`pnpm eval -- --mode live` 沿用「缺 Key 记 BLOCKED」。
