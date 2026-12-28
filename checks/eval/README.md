# `checks/eval/` —— Opt-in Agent 行为评测集与硬底盘（Plane 4）

> 面：judge（Opt-in） ｜ 合同见 [`docs/testing.md`](../../docs/testing.md)
> **装：** 声明式评测配置（[`suite.yaml`](suite.yaml)）与真实错题 YAML（`cases/*.yaml`，含真开启压缩栈第 9 簇 `compaction_and_chaos` 与不相关负控第 10 簇 `unrelated_negative_controls`）、基于 `dsh-sdk-client` / `dsh-credentials-local` / `dsh-session-snapshot` / `dsh-session-stats` / `diagnose-core` 的隔离跑器与门禁纯核（`lib/`、`run.ts`；`--mode live` 直连 DSH 原生 `.credentials.yaml` 隔离投影，免重复导出 `DEEPSEEK_API_KEY`）。
> **不装：** 默认 `pnpm test` / `pnpm check` 阻断门（评测仅通过 `pnpm eval` 显式按需运行）；运行期隔离临时 home 与评测报告一律落 [`runtime/`](../../.gitignore)。

## 目录结构

- `suite.yaml`：三重 SHA 钉死、禁缓存、`repeat >= 3` 与异源 Judge 声明配置（`pins.prompt_sha` 仅在真实跑过 `--mode live` 后刷新，严禁未经模型实跑橡皮图章刷 pin）。
- `cases/`：按行为簇分组的声明式 YAML 错题银行。
- `lib/config-audit.ts`：注释剥离、配置体检门禁（`EVAL_PROMPT_WATCH_PATHS` 精确盯住模型可见 prompt/persona/skill/pack/patch/tool/message 文件，不再笼统覆盖整个 `src/host/` 与 `src/core/roster/`）与用例预检（含 `engine: sdk` 非法专席声明硬拦）。
- `lib/workspace-diff.ts`：基于 `@deepseek-ai/dsh-session-snapshot` 的只读快照差分（`Rc / Rb / Mb`）。
- `lib/grader.ts`：Milestone DAG + 雷区一票清零 + 上岗前（No-op FAIL / 金解 PASS）自检。
- `lib/stats.ts`：无偏组合 `pass@k` / `pass^k`、`first-attempt` 隐蔽重试差、默认 `superiority` 优效门与显式 `non-inferiority` 非劣效消融门禁（硬守 `repeat >= 10`、零地板饱和与零红线负翻转）。
- `lib/metamorphic.ts`：蜕变等价触发回归 + `MR0` 去 flaky 基线（比对工具序列、专事数量与 `cabinet_ask`/`cabinet_calc`/`write` 参数签名，捕获参数漂移）。
- `lib/judge-calibration.ts`：克制离线校准评委诊断门禁（零惩罚倍数提示词扫描、跨云前缀家族归一化、Agresti-Coull 95% CI、TPR/TNR/leniency/Youden J + `ΔJ/ΔTPR/ΔTNR` 防抵消门禁、`UNKNOWN` 逃生口与零正负例 fail-closed `REJECT_FALLBACK_HUMAN_OR_CODE`；绝不阻断 PR）。`judge.enabled=true` 不是已接线路径，配置审计会直接拒绝；本轮 L4 只用确定性 rubric + repeat 3。
- `lib/harness-adapter.ts`：`DeepSeekHarness`（`dsh-sdk-client`）与真实 `AgentLoop + cabinet-host + cabinet-roster` 隔离运行适配器。
- `run.ts`：`pnpm eval` 主入口（支持 `--mode replay|noop|live`、`--metamorphic`、`--baseline`、`--gate-mode superiority|non-inferiority`、`--ni-margin <num>`、`--judge-calibration <json>`、`--audit-only`、`--json`；`--mode replay` 在 JSON 与终端显式标明仅验接线、非提示词消融证据；`judge-calibration` 仅输出离线建议报告 `blockingPrAllowed: false`，绝不阻断 PR）；`suite.yaml` 的 `acceptance` 预注册淘汰线先于运行锁定，报告写 `acceptanceFailures`，每次 trial 的原始 trace 写到同目录 `*.transcripts.jsonl` 并记入 `transcriptPath`。
