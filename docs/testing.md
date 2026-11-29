# 测试、Harness 与 Agent 评测宪法（Testing & Eval Charter）

> 本文件是本仓的**常驻质量宪法与最小可信证据地图**。
> 本仓同时具备双重身份：**Coding Agent 参与维护的 TS/Cordis 插件仓库**，以及**有状态、多席位、带安全隔离红线的生产级 AI Agent 应用**。测试与评测纪律因此覆盖四条正交平面，并始终坚持 **DSH-First、反假绿、减法先行**。

---

## 一、五条质量宪法（不可违背的工程底线）

1. **DSH-First 测试底座律（绝不重复造轮子，也不装外部重型 Eval 包）**
   - 优先复用钉住的 `vendor/dsh/` 公开发布测试与观测原语（`@deepseek-ai/dsh-agent-loop-testkit`、`@deepseek-ai/dsh-llm-replay`、`@deepseek-ai/dsh-llm-mock-server`、`@deepseek-ai/dsh-session-snapshot`、`@deepseek-ai/dsh-loader-smoke`、`@deepseek-ai/dsh-sdk-client`、`@deepseek-ai/dsh-client-test-runtime`、`@deepseek-ai/dsh-remote-mock`、`@deepseek-ai/dsh-session-stats`、`@deepseek-ai/dsh-token-meter`、`@deepseek-ai/dsh-session-query`、`@deepseek-ai/dsh-session-telemetry`）。
   - **只 Mock 昂贵或非确定性边界（LLM、外网、时钟），其下游一律走真实实现**：真实 `AgentLoop`、真实 `ToolRuntime`、真实 `SessionStore`、真实 `SlotRegistry` 与真实构建产物 `lib/`；仅将测试专用 `@deepseek-ai/*` 包写入测试/根 `devDependencies`，绝不污染 `packages/cabinet-core/` 或分发包 `dependencies`/`peerDependencies`，且绝不改动 `vendor/dsh/`（Gate 5）。
   - 严禁引入重型外部 Eval 框架（如 `promptfoo`、`deepeval`、`ragas`、`inspect_ai`）：一方面遵守硬规则 8，另一方面规避其默认缓存、静默自评、宿主机直跑与吞错重试陷阱。

2. **验证真实世界，拒绝假绿与脆弱指标**
   - **防空跑与吞码**：测试跑器必须核验真实执行用例数 `> 0`，脚本管道强制 `set -o pipefail`，绝不把 `| head`/`| tail` 或 `0` 用例空跑当作 PASS；阻断在 PR 中无故新增 `.skip`/`.only` 或文件级宽抑制注释。
   - **拒绝行覆盖率 KPI 与私域脆 Mock**：行覆盖率仅作未执行底线参考，绝不作为考核或放行依据；验收与契约测试只锁公开行为边界，不绑死私有实现符号。
   - **验证磁盘与世界终态，不信自报与确认页**：后端/工具变更必须独立重读磁盘状态并核验未涉文件未被误改；浏览器 E2E 必须同时核验 DOM 与后端落盘状态（UI 确认页 ≠ 后端持久化）。

3. **四平面正交分工（Tests Enforce Journeys, Agents Verify Goals）**
   - **Plane 1 · 静态门禁、纯核单测与裸 ESM 契约**（`checks/verify/`、`tests/core/`、`tests/composition/`、`tests/checks/`）：PR 硬阻断门，0 LLM，秒级完成。
   - **Plane 2 · 零费真实 DSH 闭环回放、故障注入与真槽位组件层**（`tests/host/`、`tests/client/`）：用 `dsh-agent-loop-testkit` + `dsh-llm-replay`（须调用 `assertConsumed()`）+ `dsh-llm-mock-server` + `dsh-session-snapshot` + `dsh-client-test-runtime` + `dsh-remote-mock` 驱动真实 DSH 循环、三档 + `matter` + `ephemeral` Prompt/Tool 黄金快照（`<= 14,000` chars 预算）与槽位注册，PR / 发版必跑，0 LLM 成本。
   - **Plane 3 · 冻结的确定性浏览器关键旅程**（`probes/cdp/`）：保留 `webui-preflight.mjs` 与 [`probes/cdp/webui-frozen-journeys.mjs`](../probes/cdp/webui-frozen-journeys.mjs)（`pnpm cdp:journeys`，基于回放 + 禁标题生成 + `port: 0` + 非压缩 JSONL 账本的 5 条确定性旅程，同验 UI DOM 与磁盘持久化）；**严禁**把高成本、低一致率的在线 Browser Agent 或未校准 VLM 截屏自判接入 PR 阻断门。
   - **Plane 4 · Opt-in 真模型行为评测**（[`checks/eval/`](../checks/eval/README.md)，`pnpm eval`；仅在修改 Prompt / 技能 / 预设 / 路由策略或升级底座模型时触发，不阻塞普通代码 PR）：声明式 6 簇 25 题错题集 + 4 组核心路由 1998 蜕变等价改写（`--metamorphic` + `MR0` 基线），基于 `dsh-sdk-client` + `dsh-session-snapshot` + `dsh-session-stats` + `diagnose-core` 规则核与克制离线校准评委诊断门禁（`REJECT_FALLBACK_HUMAN_OR_CODE`，绝不阻断 PR）。

4. **生产 Agent 评测四条硬底盘（防尺子自身撒谎）**
   - **先测尺子再测模型**：任何真模型评测管线上岗前必须通过已知答案自检——**空操作（No-op）必判 FAIL、已知参考/回放金解必判 PASS**，物理隔离每条 `(case, trial)` 的独立临时 `DSH_HOME` 与工作区，显式关闭响应缓存，并三重钉死 `model_snapshot_id` + `harness_git_sha` + `eval_dataset_sha`。
   - **有状态副作用四道防线**：① 只读基线快照键路径/文件树差分，拆分正向完成率 `Rc` 与旁表附带损伤 `Rb`/`Mb`（`T = 0` 零写入任务如 L0 闲聊严格要求 `Mb == 0`）；② 过程合规 **Milestone + Minefield DAG**，触犯安全/产品红线（如暴露内部 ID、跳过 `cabinet_calc` 心算、直写受保护记忆文件、越档承诺无权限工具、未批外发机密）一票清零；③ 关键路由入口用等价改写做 **1998 蜕变触发回归**（扣除 `MR0` 固有 flaky）抓参数漂移；④ 穿透重试遮蔽，并报 `first-attempt` 与 `final` 通过率。
   - **并列稳态与个体退化，拒信单跑均分**：关键行为评测强制 `repeat >= 3`，并列汇报无偏 `pass@k`（能力上限）、`pass^k`（连续复现稳态）与**旧对新错单实例条件负翻转（Conditional NFR）**；聚合均分上涨绝不抵消核心红线负翻转。
   - **克制使用 LLM-as-a-Judge**：能下沉代码/快照/事件断言的规则绝不交给评委；仅在主观质量维度离线抽样使用，强制**异家族锁版评委**、**提示词零惩罚倍数**（代价阈值外置代码）、拆报 `TPR/TNR/leniency/Youden J`（跨版本并控 `ΔJ`/`ΔTPR`/`ΔTNR`）并保留 `"Unknown"` 人工逃生口，**永远只放离线/发版前建议队列，绝不作 PR 阻断门**。

5. **减法先行、人工看 Trace 与探索冻结闭环**
   - **Error-Analysis-First**：评测题库从 `20–50` 条真实失败 Trace 冷启动（配合 `pnpm diagnose` 定期人工抽读与错因编码），不空想数百条合成题。
   - **探索必经分诊再冻结**：人工或代理探索发现的异常必须经「可复现证据包 → 人工分诊 → 冻结为低层确定性单测 / 回放快照 / Eval 用例」漏斗入仓，绝不将高误报探索流直通 CI 门禁。
   - **换代拆脚手架（Stress-test & Strip）**：每逢底座模型大版本升级，对存量提示词约束与脚手架跑消融核验，删掉已被模型原生吸收的旧拐杖，防止规则腐化。

---

## 二、测试分层与车道（`checks/test/run.mjs`）

| 目录 / 模式 | Lane | 测什么 | 命令 |
|---|---|---|---|
| `tests/core/*.spec.ts` | `spec` | `cabinet-core` 零依赖纯核（安全边界 FS、混沌解析、名册/6 步轮转、文件脑/冲突冻结、Lite-IFC/离线算术、确定性核验与交付读取） | `pnpm test:spec` |
| `tests/host/*.spec.ts` | `spec` | Cordis 宿主与认证路由集成测试（双防线硬拒、冻结快照、工具按档挂载与卸载清理、`cabinet_ask` / `cabinet_open_matter`、6 步轮转、`/api/cabinet.*`、DSH 闭环回放与诊断核） | `pnpm test:spec` |
| `tests/client/*.spec.ts` | `spec` | 浏览器原生槽位组件（侧栏头像/悬停/轮转/事项语法、`Cabinet` 主面板、两阶段右栏 `SourceLinkedReader` 与 `MarkdownSafe`） | `pnpm test:spec` |
| `tests/composition/*.spec.ts` | `spec` | 构建后 `lib/` 自闭性、根导出收敛与 classic-script 校验 | `pnpm test` |
| `tests/composition/*.e2e.mjs` | `e2e` | **裸 Node ESM**（无 `tsx`、无 Vitest alias）直接 `import()` `lib/index.js` / `lib/roster.js`、核验全部 `@deepseek-ai/*` 运行时导出并挂卸真实 `Context` | `pnpm test:e2e` |
| `tests/checks/*.test.mjs` | `checks` | V2 机械门禁负例（prove-it-red）、测试跑器防空跑与静音背压、冻结 CDP 旅程纯核、[`checks/eval/`](../checks/eval/README.md) 评分/配置/统计/蜕变与校准 Judge 负例单测 | `pnpm test:checks` |
| `probes/cdp/webui-frozen-journeys.mjs` | `cdp`（Opt-in） | 无真实 API Key 回放驱动的 5 条冻结 Web 旅程（多事项卡、右栏溯源、AmbientDock、Routine 与归档，前后端双核验） | `pnpm cdp:journeys` |
| `checks/eval/run.mjs` | `eval`（Opt-in） | 25 题 behavioral suite + 1998 蜕变等价触发回归（`--mode replay\|noop\|live`、`--metamorphic`） | `pnpm eval` |

---

## 三、改动面 → 最小可信证据速查

| 改动面 | 最小必跑命令 | 补充实证要求 |
|---|---|---|
| `packages/cabinet-core/**` | `pnpm typecheck && pnpm build && pnpm test:spec` | 补对应边界/互补反例单测 |
| `packages/dsh-smart-assistant/src/host/**` | `pnpm typecheck && pnpm build && pnpm test && pnpm verify` | 触及 Prompt/工具/路由/IFC 时补真实 DSH 闭环回放或黄金快照 |
| `packages/dsh-smart-assistant/src/client/**` | `pnpm typecheck && pnpm build && pnpm test && pnpm verify` | 触及布局/路由/交互时补 `pnpm preflight` + `pnpm cdp:journeys`（同验 DOM 与落盘） |
| `cordis.patch.yml` / `presets/assistant/skills/**` / `seeds/**` | `pnpm verify` + Prompt/Tool 快照 + `pnpm eval -- --mode replay --metamorphic` | 改模型可见行为契约且具备可用 Key 时，补跑 `pnpm eval -- --mode live` 多轮验证（无 Key 如实记 `BLOCKED`） |
| `checks/**` / `tools/**` / `probes/**` | `pnpm typecheck && pnpm test:checks && pnpm verify` | 新增门禁须在 `tests/checks/` 配负例红测 |
| `docs/**` / `notes/**` | `pnpm verify` | 保持链接、路径与生命周期一致 |
| 发包前验收地板 | `pnpm check && pnpm pack-parity && pnpm export-dist && pnpm release-smoke && pnpm install-parity` | 全部真实跑绿，阻塞项如实报告 |

---

## 四、开发运行态分叉说明（`tsx` 回落 vs `built` 模式）

- `tools/dev/dsh.mjs`（[`tools/dev/launch-mode.mjs`](../tools/dev/launch-mode.mjs)）默认优先走已构建的 `vendor/dsh/apps/cli/lib/bin.js`（`built` 模式）；若 `vendor/UPSTREAM.md` 比构建产物新或尚未构建，会静默回落 `tsx` 源码模式（通过 `tsconfig.tsx.json` 映射 `@deepseek-ai/*` 到 `src/`，会掩盖 `const enum` 擦除类构建缺陷）。
- 强制验证真实 `built` 运行态时，请使用 `ASSISTANT_DSH_FROM_SOURCE=0 pnpm dsh --profile dev --dump-config` 或直接运行 `pnpm test:e2e` / `pnpm release-smoke`。
