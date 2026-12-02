---
status: 排查中
severity: P1
opened: 2026-12-02
---

# BUG-172：Headless（`dev-task` + `profile-patch-headless.yml`）未激活 `cabinet-general` 预设，仍挂载编程 Agent 人格与 `bash`/`web_search` 并泄漏仓内 `AGENTS.md` 与开发技能

> 严重级别：P1（Headless 安全隔离、能力预设与 `repo-live-probe` 实测真源彻底脱节）｜发现：2026-12-02（RE-03 探索式测试 E5 隔离真 Headless 运行解包会话日志确认）｜状态：排查中

[tools/dev/overlays/profile-patch-headless.yml](../../tools/dev/overlays/profile-patch-headless.yml) 试图通过插入 `agent-preset-registry`（`default: cabinet-general`）让 `dev-task` headless 运行在 `cabinet-general` 预设下。实测在带 `.cabinet-desk` 的干净工作台内跑真实 headless one-shot 并解包 `session.v4.jsonl.zstd` 后证实：上游 `headless-runner` 根本不消费 `agent-preset-registry`，结果每次 `dev-task` 运行都以原生编程 Agent 身份挂载 `bash`/`web_search`/`web_fetch`，且 100% 泄漏仓库根 `AGENTS.md` 与开发技能、零加载 13 个幕僚技能。

## 现象与现场证据

在隔离目录 `runtime/tmp/explore/e5-dirty-home-ops/probe4-work/home` 按 `setup.sh` 同款流程建 `--from-default-profile headless` profile，安装 `packages/dsh-smart-assistant` 与 `profile-patch-headless.yml`，并在含 `.cabinet-desk` 的 `<home>/cabinet/desk` 目录运行真实 headless one-shot，解包落盘 `session.v4.jsonl.zstd` 实测：

1. **会话头无 `agentPreset`**；
2. **`system/message` 退回编程 Agent 人格**：`"You are an AI agent powered by DeepSeek Harness.\n\nYou are a coding agent powered by the deepseek-flash model."`（`cordis.patch.yml` 的幕僚人格与分级规则全未生效）；
3. **`request/header.header.tools` 挂载物理禁用工具**：含 `bash`、`job_kill`、`job_list`、`job_output`、`web_fetch`、`web_search`、`exit_plan_mode`、`subagent_fork`、`workflow`；
4. **开发上下文泄漏 & 13 个幕僚技能 0 加载**：`AGENT_INSTRUCTIONS leaked AGENTS.md?: true`、`SKILL_CATALOG has decision-routing?: false`、`SKILL_CATALOG has dev-startup?: true`。

## 根因（读码确认）

1. 上游 [vendor/dsh/packages/bundle/headless/src/index.ts:336-353](../../vendor/dsh/packages/bundle/headless/src/index.ts#L336-L353) 明确设计 `headless-runner` 直接从全局宿主机平面读取模型可见行，不消费 `agent-preset-registry`（注释原文：`This bundle composes no preset roster, so the model-facing rows sit in the host plane and the agent reads them from the global layer.`）；
2. [profile-patch-headless.yml:1-11](../../tools/dev/overlays/profile-patch-headless.yml#L1-L11) 仅插入 `agent-preset-registry` 并禁用 `cabinet-roster`，未在根平面禁用 `tool-bash`/`tool-pwsh`/`tool-jobs`/`tool-web`/`plan-mode`/`tool-subagent-fork`/`tool-workflow`，也未覆盖根平面 `system-prompt`、`agent-instructions`（缺 `.cabinet-desk` 根边界）与 `skill-filesystem`（仍 `includeDefaultRoots: true` 且无 `bundledSkillDir`）。

## 复现

1. 运行 `node runtime/tmp/explore/e5-dirty-home-ops/probe4-headless-parity.mjs` 构建隔离 headless profile。
2. 在 `<probe4-work>/home/cabinet/desk` 中以 `DSH_HOME=<probe4-work>/home` 执行 `node vendor/dsh/apps/cli/lib/bin.js --profile test-headless --patch tools/dev/overlays/profile-patch-headless.yml "ping"`。
3. 用 `readSessionLogFile` 解包生成的 `session.v4.jsonl.zstd`，观察 `system/message` 含 `coding agent`、工具含 `bash`/`web_search`/`web_fetch`、`AGENTS.md` 与 `dev-startup` 泄漏进上下文且缺失全部幕僚技能。

## 修复方案（候选，未选定）

- **方案 A（推荐：在 `profile-patch-headless.yml` 对齐根平面为 `cabinet-general`）**：不碰 `vendor/dsh`，在 `tools/dev/overlays/profile-patch-headless.yml` 中显式禁用 `tool-bash`/`tool-pwsh`/`tool-jobs`/`tool-web`/`plan-mode`/`tool-subagent-fork`/`tool-workflow`，并覆盖根平面 `system-prompt`、`agent-instructions`（加 `.cabinet-desk` 根标记）与 `skill-filesystem`（关默认根并挂 `bundledSkillDir`）。优点：让 `pnpm dsh --profile dev-task` 与 `repo-live-probe` 测到与 Web 端 `cabinet-general` 一致的真实请求面；代价：需保持 overlay 与 `cordis.patch.yml` 的 `cabinet-general` 同步（可加门禁或单测护航）。
- **方案 B（最小隔离 + 改写 `repo-live-probe` 文档口径）**：在 `profile-patch-headless.yml` 仅封禁 `tool-bash`/`tool-web` 与开发上下文泄漏，并明确 `dev-task` 仅测 `cabinet-host` 服务活性、模型可见面验证统一改走 `sdk-app + agentPresets`。缺点：失去一条命令直接 live-probe 预设的能力。
