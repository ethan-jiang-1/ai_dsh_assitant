---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-390：随包与发行手册中的 Headless 安装指引遗漏根平面裁剪，致按手册安装的 Headless 实例以无约束编码代理启动

> 严重级别：P1（按随包 README / 安装手册部署的 Headless 实例默认暴露 `bash`、`web_fetch`、`web_search`、`subagent_fork`、`workflow` 等全部编码工具）｜发现：2026-12-05（Charter 6 源码审计 + tarball 干净 Headless profile 实测）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/README.md`](../../../packages/dsh-smart-assistant/README.md#L28)
  - [`tools/release/export-dist.mjs`](../../../tools/release/export-dist.mjs#L255-L267)
  - [`vendor/dsh/packages/bundle/headless/src/index.ts`](../../../vendor/dsh/packages/bundle/headless/src/index.ts#L212-L221)
- 跑过：`node runtime/tmp/scratch/charter-6/repro-clean-headless.mjs`（干净 `headless` profile 安装 `dsh-smart-assistant-0.2.0.tgz` 并套用 `README.md:28` / `_dist/安装手册.md` §五 patch 后运行 `dsh --profile hl --json ping`）
- 看到输出：
  - 会话日志显示系统提示仍是 `"You are a coding agent powered by the deepseek-flash model."`；
  - 实际挂载工具清单包含 `'bash'`、`'web_fetch'`、`'web_search'`、`'subagent_fork'`、`'workflow'`、`'exit_plan_mode'`、`'job_kill'`、`'job_list'`、`'job_output'` 与 `'session_recall'` 并存。

## 根因（读码确认）
上游 `headless-runner`（`vendor/dsh/packages/bundle/headless/src/index.ts:212-221`）直接从根宿主平面加载 `system-prompt`、`agent-instructions`、`skill-filesystem` 及全局工具行，并不消费 `agent-preset-registry`。仓内开发态 `dev-task` 靠 `tools/dev/overlays/profile-patch-headless.yml` 单独禁掉了 `tool-bash`、`tool-web`、`tool-jobs`、`plan-mode`、`tool-subagent-fork`、`tool-workflow` 等；但随包分发的 `README.md:28` 与 `export-dist.mjs:255-267` 生成的 `安装手册` §五只让用户加 `agent-preset-registry`（`default: cabinet-general`）和 `cabinet-roster: { disabled: true }`，完全遗漏根平面工具与指令隔离。

## 复现
1. 新建干净 `--from-default-profile headless` profile，安装打包产出的 `dsh-smart-assistant-0.2.0.tgz`。
2. 按 `README.md:28` / `安装手册` §五配置 `agent-preset-registry` 与 `cabinet-roster: { disabled: true }`。
3. 运行一次性会话并检查会话 JSONL，观察 `bash` / `web_fetch` / `subagent_fork` / `workflow` 与编码系统提示全部生效。

## 修复方案（候选，未选定）
- 方案 A：由与 `profile-patch-headless.yml` 同源的单一真相随包导出 `./headless.patch.yml`（显式禁用 `cabinet-roster` 与编码/外网/jobs 根平面工具并对齐指令/技能根），并更新 `README.md` 与 `export-dist.mjs` §五指引直接引用它。（代价：保持 Web 默认 `cordis.patch.yml` 干净，且给 Headless 用户提供与 `dev-task` 一致的物理隔离基线。）
- 方案 B：在 `cordis.patch.yml` 按运行态检测 `headless-runner` 条件裁剪根平面工具，或将随包 README §五明确收敛为仅支持 Web profile。（代价：条件 patch 会增加跨 bundle 组合脆弱性，而收敛文档则失去正式 Headless 交付能力。）

## 修好定义

- 导出与 profile-patch-headless.yml 经 Gate 8 YAML 对齐的 ./headless.patch.yml，并同步随包 README 与安装手册 §五完整根平面隔离指引。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 5）
- 关联验证套件：[cabinet-composition.spec.ts](../../../tests/host/cabinet-composition.spec.ts) · [v2-gates.test.mjs](../../../tests/checks/v2-gates.test.mjs)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
