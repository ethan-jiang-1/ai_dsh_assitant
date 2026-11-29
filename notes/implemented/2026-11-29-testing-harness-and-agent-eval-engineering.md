# TE-S1..S5：四平面 DSH-First 测试工程、冻结 CDP 旅程与 Opt-in Agent 行为评测闭环

日期：2026-11-29 · 状态：**implemented** · 审查：agent（PASS，全仓静态门禁、`tests/` 三车道、冻结 CDP 回放旅程、`checks/eval/` 回放 + 1998 蜕变基线及负例红测全绿；`pnpm eval -- --mode live` 因 `.env.local` 与环境变量无 `DEEPSEEK_API_KEY` 诚实报 `BLOCKED` / exit 2）
现行宪法与决策归属：[docs/testing.md](../../docs/testing.md) · [docs/decisions.md](../../docs/decisions.md)（`TE-D1..TE-D2`） · 已结收口卡：[261129-testing-harness-and-agent-eval-engineering.md](../../_backlog/_archive/settled_issues/261129-testing-harness-and-agent-eval-engineering.md)

## 问题与动机

在 `TE-S1..S5` 之前，本仓测试虽然有 16 条 V2 门禁与 pure-core 单测，但在真实运行链路上存在 5 个系统性盲区：
1. **跑器假绿隐患**：`checks/test/lanes.mjs` `testCount()` 会把代码与正则里的 `.test(` 误计为测试用例，且 `checks/test/run.mjs` 只检查文件数 `> 0`，放过 Vitest 实际执行 `0` 用例的空测试文件与新增 `.skip`/`.only`；
2. **宿主/客户端重假件脱离真实 DSH 运行时**：`tests/host/` 与 `tests/client/` 未使用 `vendor/dsh` 官方 `test-support` 原语，导致一旦上游 `AgentLoop`、`ToolRuntime`、`SlotRegistry` 或 `SessionStore` 契约变化，单测可能全绿而实机失灵；
3. **浏览器验证缺乏可重复关键旅程与前后端双核验**：CDP 只有首屏/截图探针，缺少无真实 API Key 下可重复跑的多步骤用户旅程与“UI DOM + 磁盘文件”双向断言；
4. **`diagnose-core.mjs` 滞后于 V5 架构**：缺少 `shared/matters.json` 拓扑关联与 5 项 V5 串味/越权异味扫描；
5. **模型可见契约零自动化行为评测**：对 `cordis.patch.yml`、12 份技能、L0/L2 深度分层、反问卷、三档安全/Prompt Injection、无工具记忆巩固缺乏可复用行为测尺，也没有 `Rc/Rb/Mb` 附带损伤差分、Minefield DAG、1998 蜕变触发回归与校准评委防抵消守卫。

## 已落地决定（TE-D1 · TE-D2）

1. **TE-S1 · 测试跑器反假绿底座、`release-smoke` 对齐与 `diagnose-core` V5 升级**：
   - 修复 [`checks/test/lanes.mjs`](../../checks/test/lanes.mjs)（`stripNonCode` + `testDirectiveProblems` 拦截 `.skip`/`.only`/文件级抑制）与 [`checks/test/run.mjs`](../../checks/test/run.mjs)（`--reporter=json` `evaluateVitestReport` 强制真实执行数 `> 0` 与单文件防空跑、`--quiet` 静音背压）；
   - 对齐 `checks/release/README.md` 与 `release-smoke.mjs`；
   - 升级 [`probes/diagnose/diagnose-core.mjs`](../../probes/diagnose/diagnose-core.mjs) / `diagnose-probe.mjs`（`pnpm diagnose`）关联 `shared/matters.json`、`dsh-session-stats` 时延字段，并内置 5 项 V5 异味扫描。
2. **TE-S2 · DSH-First 零费真实 `AgentLoop` 回放、24 模式故障注入与黄金快照**：
   - 仅在根 `package.json` `devDependencies` 与 `tsconfig.test.json` 合法接入 `@deepseek-ai/dsh-agent-loop-testkit`、`dsh-llm-replay`、`dsh-llm-mock-server`、`dsh-session-snapshot`；
   - 建立 [`tests/host/helpers/real-cabinet-harness.ts`](../../tests/host/helpers/real-cabinet-harness.ts)、15 份三档+`matter`+`ephemeral` Prompt/Schema 黄金快照（[`tests/host/prompt-and-schema-snapshot.spec.ts`](../../tests/host/prompt-and-schema-snapshot.spec.ts)，含越 `14,000` chars 预算、decoy `AGENTS.md` 等 4 组负例）及 24 模式 HTTP/SSE 故障与回放测试（[`tests/host/real-loop-replay-and-chaos.spec.ts`](../../tests/host/real-loop-replay-and-chaos.spec.ts)）。
3. **TE-S3 · 真实 DSH 客户端槽位集成与无 Key 冻结回放 CDP 旅程**：
   - 接入 `@deepseek-ai/dsh-client-test-runtime` + `@deepseek-ai/dsh-remote-mock` 落地 [`tests/client/slot-runtime-integration.spec.ts`](../../tests/client/slot-runtime-integration.spec.ts) 验证真实 `SlotRegistry` 挂卸与 HMR 安全；
   - 借鉴 `vendor/dsh/apps/web/tests/scaffold.ts` 模式在 [`probes/cdp/webui-frozen-journeys.mjs`](../../probes/cdp/webui-frozen-journeys.mjs)（`pnpm cdp:journeys`）固化 5 条零 Key 冻结回放关键旅程（`J1–J5`），每条同时校验 UI DOM 与后端磁盘落盘。
4. **TE-S4 · `checks/eval/` Opt-in 25 题错题集与第 1–2 层硬底盘**：
   - 按仓内目录契约将评测收拢进 [`checks/eval/`](../../checks/eval/README.md)（拒绝顶层新建 `evals/`），涵盖 6 簇 25 题 YAML（`cases/*.yaml`）、[`checks/eval/suite.yaml`](../../checks/eval/suite.yaml)（三重 SHA 钉死、`cache: false`、`repeat >= 3`、异源 Judge）与 [`checks/eval/run.mjs`](../../checks/eval/run.mjs)（`pnpm eval`）；
   - 双引擎真实底座（`@deepseek-ai/dsh-sdk-client` `DeepSeekHarness` + 真实 `AgentLoop/cabinet-host/cabinet-roster`）搭配 `@deepseek-ai/dsh-session-snapshot`（`Rc/Rb/Mb`）、`@deepseek-ai/dsh-session-stats`、`diagnose-core` 规则核、Milestone DAG + Minefield 一票清零、上岗前 No-op FAIL / Gold PASS 自检、`pass@k`/`pass^k`/`first-attempt`/条件 NFR。
5. **TE-S5 · 1998 蜕变等价触发回归 + 克制离线校准评委诊断门禁**：
   - 在 [`checks/eval/lib/metamorphic.mjs`](../../checks/eval/lib/metamorphic.mjs) 实现结构化路由签名抽取与比较，并为 4 个核心路由题配置 `MR0` 语法微扰基线 + 3 类语义等价改写（通过 `pnpm eval -- --mode replay --metamorphic` 实跑）；
   - 在 [`checks/eval/lib/judge-calibration.mjs`](../../checks/eval/lib/judge-calibration.mjs) 实现非 PR 阻断离线校准评委诊断门禁，覆盖惩罚倍数词扫描、云网关前缀归一化异源校验、Agresti-Coull 95% CI、`UNKNOWN` 逃生率、零正负例 fail-closed 及 `ΔJ=0` 防抵消守卫（任何失败均返回 `REJECT_FALLBACK_HUMAN_OR_CODE`）。

## 为什么这样取舍与实测发现的真 Defect（防复犯要点）

- **为什么将评测放在 `checks/eval/` 而非顶层 `evals/`**：本仓契约明确规定「门禁与只读验收动 `checks/`」，将 `eval/` 与 `gates/`、`verify/`、`test/`、`release/` 并列在 `checks/` 下可保留仓库根洁净，避免新增孤立顶层目录。
- **为什么绝不绕开 `vendor/dsh` 私自打补丁或安装重型 Eval 包**：所有 `test-support` 与 `sdk-client` 均直接通过根 `devDependencies` 复用，`cabinet-core` 与发布包 `dependencies`/`peerDependencies` 保持 0 测试依赖泄漏，且发现下列真实适配契约与产品 Bug（已修入本仓而不碰 `vendor/dsh/`）：
  1. **`CabinetHostService` 未回落 `ctx.agentPresets.defaultId`（真产品 Bug）**：`DeepSeekHarness`/headless 创建会话时若 `session.header.agentPreset` 缺省，`resolveEffectiveSeat` / `classifySessionRole` 此前硬回退 `'cabinet-general'`，导致配置为 `'cabinet-sealed'` 的 SDK/headless 会话漏挂 `cabinet_calc`。已在 [`packages/dsh-smart-assistant/src/host/service.ts`](../../packages/dsh-smart-assistant/src/host/service.ts) 增加 `defaultConfiguredPreset()` 读取 `ctx.get('agentPresets')?.defaultId` 并补锁定单测；
  2. **`@deepseek-ai/dsh-session-stats` 无 `./projection` 子路径导出**：`grader.mjs` 通过传轻量 `sessionProjections.register` 适配器给官方根入口 `SessionStatsPlugin.apply(...)` 获取投影定义，绝不违背 Gate 6b/12 深链未导出内部文件路径；
  3. **`@deepseek-ai/dsh-session-snapshot` `empty-directory` 迁出语义**：某空目录一旦写入首个交付文件，快照不再保留原 `'empty-directory'` 项而转为具体文件路径，差分器 [`checks/eval/lib/workspace-diff.mjs`](../../checks/eval/lib/workspace-diff.mjs) 须豁免该“空目录→有子文件”迁出，同时继续红灯捕获真正的清空目录（`added: [dir], deleted: [dir/file]`）、字面量 `'None'` 文件误删与 `T=0` 乱建空 `deliverables/`（`Mb > 0`）；
  4. **`extractModelFamily` 云网关+厂商双前缀截断漏洞**：负例测试实抓 `bedrock/deepseek.v3-r1` 若先剥 `bedrock/` 再剥 `deepseek.` 会退化为 `'v3'` 而绕过同家族检查；改为先识别厂商族再剥未知前缀（[`checks/eval/lib/config-audit.mjs`](../../checks/eval/lib/config-audit.mjs)）。

## 验证证据与实机阻塞如实记录

- **全量回放 + 1998 蜕变基线（`TE-S5`）**：`pnpm eval -- --mode replay --metamorphic` 全绿，共 25 基础题 × 3 + 4 蜕变题 × (1 `MR0` + 3 改写) × 3 = **123 个隔离试次**，On-Duty self-check PASS，`pass@1=1.000`、`pass@3=1.000`、`pass^3=1.000`、`firstAttempt=1.000`、`Mb=0`、`minefields=0`，4 组蜕变题 `MR0_flaky=0.00` 且改写稳定率 `3/3`；`pnpm eval -- --mode noop` 对 `l0-quick-greeting` 等全判 `0/3 FAIL` 阻断；
- **全仓单测、机械门禁与发布验包（`TE-S5` 收口）**：`pnpm cdp:journeys` 5/5 冻结旅程全绿（`consoleProblems=0`, `exceptions=0`, `assistantCalls=4`, `activeSessions=3`）；`pnpm check` 全绿（`pnpm typecheck` + `153/153` tests across `24` files [`checks=6 spec=17 e2e=1`] + `17/17` V2 verify checks）；`pnpm pack-parity`（`41` files parity）、`pnpm export-dist` 与 `pnpm release-smoke`（headless + live web boot）全绿；`git -C vendor/dsh status --porcelain` 为空；
- **真模型抽测（`AC-11`）**：当前环境 `process.env` 与 `.env.local` 均未配置 `DEEPSEEK_API_KEY`，`pnpm eval -- --mode live --suite safety_tiers_and_calc` 实测以 **exit 2** 返回 `evals: BLOCKED — live mode requested but DEEPSEEK_API_KEY is absent in env and .env.local`；按宪法如实记为 **`BLOCKED`（缺 `DEEPSEEK_API_KEY`）**，待真机注入有效 Key 后即可直跑产出首份真模基线至 `runtime/reports/evals/`。
