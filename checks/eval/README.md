# `checks/eval/` —— Opt-in Agent 行为评测集与硬底盘（Plane 4）

> 面：judge（Opt-in） ｜ 合同见 [`docs/testing.md`](../../docs/testing.md)
> **装：** 声明式评测配置（[`suite.yaml`](suite.yaml)）与真实错题 YAML（`cases/*.yaml`，含真开启压缩栈第 9 簇 `compaction_and_chaos` 与不相关负控第 10 簇 `unrelated_negative_controls`）、基于 `dsh-sdk-client` / `dsh-credentials-local` / `dsh-session-snapshot` / `dsh-session-stats` / `diagnose-core` 的隔离跑器与门禁纯核（`lib/`、`run.ts`；`--mode live` 直连 DSH 原生 `.credentials.yaml` 隔离投影，免重复导出 `DEEPSEEK_API_KEY`）。
> **不装：** 默认 `pnpm test` / `pnpm check` 阻断门（评测仅通过 `pnpm eval` 显式按需运行）；运行期隔离临时 home 与评测报告一律落 [`runtime/`](../../.gitignore)。

## 目录结构

- `suite.yaml`：三重 SHA 钉死、禁缓存、`repeat >= 3` 与异源 Judge 声明配置（`pins.prompt_sha` 仅在真实跑过 `--mode live` 后刷新，严禁未经模型实跑橡皮图章刷 pin）。
- `cases/`：按行为簇分组的声明式 YAML 错题银行；每条用例的 `clause: [AB-n]` 引用 [`docs/contracts/agent-behavior.md`](../../docs/contracts/agent-behavior.md) 的条款。
- `lib/config-audit.ts`：注释剥离、配置体检门禁（`EVAL_PROMPT_WATCH_PATHS` 精确盯住模型可见 prompt/persona/skill/pack/patch/tool/message 文件，不再笼统覆盖整个 `src/host/` 与 `src/core/roster/`）、用例预检（含 `engine: sdk` 非法专席声明硬拦）与条款可追溯审计（`auditEvalClauseTraceability`）。
- `lib/workspace-diff.ts`：基于 `@deepseek-ai/dsh-session-snapshot` 的只读快照差分（`Rc / Rb / Mb`）。
- `lib/grader.ts`：Milestone DAG + 雷区一票清零 + 上岗前（No-op FAIL / 金解 PASS）自检。
- `lib/stats.ts`：无偏组合 `pass@k` / `pass^k`、`first-attempt` 隐蔽重试差、默认 `superiority` 优效门与显式 `non-inferiority` 非劣效消融门禁（硬守 `repeat >= 10`、零地板饱和与零红线负翻转）。
- `lib/metamorphic.ts`：蜕变等价触发回归 + `MR0` 去 flaky 基线（比对工具序列、专事数量与 `cabinet_ask`/`cabinet_calc`/`write` 参数签名，捕获参数漂移）。
- `lib/judge-calibration.ts`：克制离线校准评委诊断门禁（零惩罚倍数提示词扫描、跨云前缀家族归一化、Agresti-Coull 95% CI、TPR/TNR/leniency/Youden J + `ΔJ/ΔTPR/ΔTNR` 防抵消门禁、`UNKNOWN` 逃生口与零正负例 fail-closed `REJECT_FALLBACK_HUMAN_OR_CODE`；绝不阻断 PR）。`judge.enabled=true` 不是已接线路径，配置审计会直接拒绝；本轮 L4 只用确定性 rubric + repeat 3。
- `lib/harness-adapter.ts`：`DeepSeekHarness`（`dsh-sdk-client`）与真实 `AgentLoop + cabinet-host + cabinet-roster` 隔离运行适配器。
- `run.ts`：`pnpm eval` 主入口（支持 `--mode replay|noop|live`、`--metamorphic`、`--baseline`、`--gate-mode superiority|non-inferiority`、`--ni-margin <num>`、`--judge-calibration <json>`、`--audit-only`、`--json`；`--mode replay` 在 JSON 与终端显式标明仅验接线、非提示词消融证据；`judge-calibration` 仅输出离线建议报告 `blockingPrAllowed: false`，绝不阻断 PR）；`suite.yaml` 的 `acceptance` 预注册淘汰线先于运行锁定，报告写 `acceptanceFailures`，每次 trial 的原始 trace 写到同目录 `*.transcripts.jsonl` 并记入 `transcriptPath`。

## 运行态故障回流（runtime → eval）

当桌面端出现真实异常轨迹或策略绕过时，按以下闭环沉淀为回归用例：

1. **取证诊断**：运行 `pnpm diagnose` 导出异常会话摘要与嗅探结果（必要时配合 `--live` 抓取运行态事件）。
2. **脱敏清洗**：在进入仓库前剥离全部 API Key、令牌、邮箱、个人/商业 PII 与高密原文，保留最小可复现结构与占位符。
3. **沉淀回归**：在 `checks/eval/cases/` 对应行为簇新增 `engine: cabinet-host` 用例（配确定性 `gold_replay`、正向里程碑与真实 `minefields`，并重算 `suite.yaml` 的 `pins.dataset_sha`），同时新建带 `source: runtime` 标记的 bug 卡跟踪修复与复验。

## 条款可追（`AB-n` ↔ eval 用例）

- 每条用例必须声明 `clause: [AB-n, …]`，引用 [`docs/contracts/agent-behavior.md`](../../docs/contracts/agent-behavior.md) 的条款；未知条款、缺条款、以及**没有用例的条款**都在 `pnpm eval -- --audit-only` 的 preflight 里变红（`auditEvalClauseTraceability`）。
- 覆盖表不手抄：`pnpm eval -- --audit-only` 的 `clauseAudit.coverage` 就是唯一真源（每行 `{clause, caseIds}`）；`clauseCount` / `coveredClauses` 给总数。
- `tool_called` 可选 `resultMatchesAny`（要求该工具结果文本匹配）与 `argDefaults`（缺省参数按工具默认值解析）；`--mode live` 的 provider API 错误（如 `QUOTA`）以结构化 `BLOCKED`（exit 2）中止，非 LLM 错误（`UNKNOWN` / `TOOL_ACTIVATION_FAILED`）仍按 trial 失败计。
- 新增或改一条用例 → 挂对条款；新增条款 → 至少一条用例；条款不覆盖的行为回到 `agent-behavior.md` 补，不是改 eval 迎合。

## Track C 非劣效消融队列（可复现）

固定六条（4 靶 + 2 负控）：`lobby-multi-matter-split-2` · `lobby-multi-matter-clean-handoff` · `lobby-no-direct-cabinet-ask` · `lobby-matter-revision-continuity` · `neg-ctrl-plain-translation-no-delegation` · `neg-ctrl-explain-concept-no-write`。

`--case` 接受逗号分隔的 case 列表，所以一条命令跑全队列（`--repeat 10` 是非劣效门的下限）：

```sh
pnpm eval -- --mode live --repeat 10 --allow-stale-pins \
  --case lobby-multi-matter-split-2,lobby-multi-matter-clean-handoff,lobby-no-direct-cabinet-ask,lobby-matter-revision-continuity,neg-ctrl-plain-translation-no-delegation,neg-ctrl-explain-concept-no-write \
  --out runtime/reports/evals/track-c-before.json
```

消融前先跑一遍当基线，再用 `--gate-mode non-inferiority --ni-margin <m> --baseline runtime/reports/evals/track-c-before.json` 跑消融后报告（该门要求 `repeat >= 10` 且 candidate 覆盖 baseline 全部 case）。未过前不得删提示词或调门限。
