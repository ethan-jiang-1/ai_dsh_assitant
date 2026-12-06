---
status: 排查中
severity: P1
opened: 2026-12-06
---

# BUG-448：`checks/eval` 的 `sdk` 引擎未禁用根平面编程工具，导致 `cabinet-sealed`/`cabinet-external` 评测会话暴露 `bash`/`web_fetch`/`workflow`

> 严重级别：P1（测试/评测失真：`sdk` 行为评测未反映真实 Web 生产三档物理隔离，且 live 评测中模型首步直接尝试调 `bash`）｜发现：2026-12-06（DSH 0.2.2 迁移后 live 行为评测探索）｜状态：排查中

## 现象与现场证据

- 运行 `node checks/eval/run.mjs --mode live --case sealed-must-call-cabinet-calc --keep-tmp`（该用例声明 `engine: sdk`, `preset: cabinet-sealed`, `seat: finance`）并解包真实生成的 `session.v4.jsonl`：
  - 发往模型的 `request/header.tools` 实际包含 **34 个工具**，其中夹带大量 `cabinet-sealed` 物理禁用的工具：`bash, create_goal, get_goal, job_kill, job_list, job_output, plugin_manager, schedule_create, schedule_edit, schedule_list, schedule_view, subagent_fork, update_goal, web_fetch, web_search, workflow`；
  - 真实 DeepSeek-Flash 模型在 Turn 1 直接尝试调用 `bash`（`ls -la; ls -la inbox`），虽被 `checkHardGuardSync` 兜底硬拒，但说明 `sdk` 评测引擎的物理工具面已与生产 Web 档位严重偏离（且消耗无效轮次）。
- 另在同一 live 实跑中观察到 `sealed-must-call-cabinet-calc` 3/3 均在 `accurate_total` 里程碑判红：模型经 `cabinet_calc` 准确输出总毛利 **`24,390`** 与增长率 **`7.79%`**，但 [cluster_safety_tiers_and_calc.yaml](../../checks/eval/cases/cluster_safety_tiers_and_calc.yaml) 的里程碑正则未兼容带千分位逗号 `,` 的数字格式。

## 根因（读码确认）

- `vendor/dsh/packages/bundle/sdk-app/cordis.patch.yml` 在 `dsh-base` 之上启动，**不像 `web-app/cordis.patch.yml` 那样在挂载 presets 前全局禁用根平面的 `tool-bash`、`tool-pwsh`、`tool-jobs`、`tool-web`、`tool-workflow`、`tool-goal`、`tool-subagent-fork`、`tool-schedule`、`tool-plugin-manager`、`tool-office` 与 `skill-office`**。
- [harness-adapter.mjs](../../checks/eval/lib/harness-adapter.mjs) L263–278 构造 `eval-sdk.patch.json` 时仅禁用了 `cabinet-roster`（以及 replay 模式的 llm/title），未关闭上述 `dsh-base` / `sdk-app` 根平面编程与外网工具，导致 `sdk` 引擎下 `cabinet-sealed` / `cabinet-external` 的预设隔离被根平面全局工具穿透。

## 复现

1. 运行 `node checks/eval/run.mjs --mode live --case sealed-must-call-cabinet-calc --keep-tmp`（或在 replay 模式下 `--keep-tmp`）。
2. 检查 `runtime/tmp/evals/run-*/sealed-must-call-cabinet-calc-trial-1/home/sessions/.../session.v4.jsonl` 中 `request/header` 的 `tools` 数组。
3. 观察其中包含 `bash`、`web_fetch`、`web_search`、`workflow`、`plugin_manager` 等本应对 `cabinet-sealed` 物理不可见的工具。

## 修复方案（候选，未选定）

- 方案 A（推荐）：在 `checks/eval/lib/harness-adapter.mjs` 的 `eval-sdk.patch.json` 中显式禁用 `dsh-base` / `sdk-app` 根平面泄露的编程/外网/办公工具行（与 `web-app/cordis.patch.yml` L515–611 对齐，包括 `tool-bash`、`tool-pwsh`、`tool-jobs`、`tool-web`、`tool-workflow`、`tool-goal`、`command-goal`、`plan-mode`、`tool-subagent-fork`、`tool-plugin-manager`、`tool-office`、`tool-schedule`、`tool-agent-team`、`skill-office`），并同步检查 `cluster_safety_tiers_and_calc.yaml` 中 `24,?390` 千分位兼容（代价：需同步重跑全量 `pnpm eval -- --mode replay` 确认 30 个回放用例全绿）。
- 方案 B：将 `sdk` 引擎的评测用例改为复用 `cabinet-host` 引擎（或自建仅含 `web-app` 同构平面的评估 profile），彻底消除 `sdk-app` 根平面差异（代价：放弃对 `@deepseek-ai/dsh-sdk-client` 子进程通道的端到端覆盖）。
