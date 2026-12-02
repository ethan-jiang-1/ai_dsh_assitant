---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-172：Headless（`dev-task` + `profile-patch-headless.yml`）未激活 `cabinet-general` 预设，仍挂载编程 Agent 人格与 `bash`/`web_search` 并泄漏仓内 `AGENTS.md` 与开发技能

> 严重级别：P1（Headless 安全隔离、能力预设与 `repo-live-probe` 实测真源彻底脱节）｜发现：2026-12-02（RE-03 探索式测试 E5 隔离真 Headless 运行解包会话日志确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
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

## 修复方案（选定：方案 A，overlay 对齐根平面 + 单测护航）

- **方案 A（推荐：在 `profile-patch-headless.yml` 对齐根平面为 `cabinet-general`）**：不碰 `vendor/dsh`，在 `tools/dev/overlays/profile-patch-headless.yml` 中显式禁用 `tool-bash`/`tool-pwsh`/`tool-jobs`/`tool-web`/`plan-mode`/`tool-subagent-fork`/`tool-workflow`，并覆盖根平面 `system-prompt`、`agent-instructions`（加 `.cabinet-desk` 根标记）与 `skill-filesystem`（关默认根并挂 `bundledSkillDir`）。优点：让 `pnpm dsh --profile dev-task` 与 `repo-live-probe` 测到与 Web 端 `cabinet-general` 一致的真实请求面；代价：需保持 overlay 与 `cordis.patch.yml` 的 `cabinet-general` 同步（可加门禁或单测护航）。
- **方案 B（最小隔离 + 改写 `repo-live-probe` 文档口径）**：在 `profile-patch-headless.yml` 仅封禁 `tool-bash`/`tool-web` 与开发上下文泄漏，并明确 `dev-task` 仅测 `cabinet-host` 服务活性、模型可见面验证统一改走 `sdk-app + agentPresets`。缺点：失去一条命令直接 live-probe 预设的能力。

## 修好定义

1. `tools/dev/overlays/profile-patch-headless.yml` 在**根平面**禁用编程 Agent 的工具行：`tool-bash`、`tool-pwsh`、`tool-jobs`、`tool-web`、`plan-mode`、`tool-subagent-fork`、`tool-workflow`（`cabinet-roster` 仍禁用）；不再挂载 `bash`/`pwsh`、`job_*`、`web_search`/`web_fetch`、`exit_plan_mode`、`subagent_fork`、`workflow`。
2. 根平面模型可见面与 `cabinet-general` 预设**逐字一致**：`system-prompt.personaPrefix`（含原样换行）、`agent-instructions`（`maxBytes: 65536` + `projectRootMarkers: [.cabinet-desk, .git]`）、`skill-filesystem`（`includeDefaultRoots: false` + `<dshHome>/cabinet/skills` + `<dshHome>/skills` + `bundledSkillDir=<包>/presets/assistant/skills`，连 `!!js` 表达式文本都相同）。
3. 真 boot 行为：同一 headless 平面**无 overlay** 时人格为 `coding agent`、`dev-startup` 开发者技能可见；**加 overlay** 后人格为幕僚人格、`decision-routing` 等 13 个幕僚技能在目录、`dev-startup` 消失、真实回合的 `agent-instructions` 不再含仓根 `AGENTS.md`。
4. 每个被禁用的行 id 都必须在 vendor `bundle/base` 平面中存在（patch 打到不存在的 id 只 warn 不生效，改名会静默漏放行——单测引脚）。
5. 保留 `agent-preset-registry` insert（`default: cabinet-general`）：headless 根会话不消费它，但 `cabinet-host` 靠它解析硬守卫档位、`cabinet_ask` 靠它 spawn 专家席。

## 验收证据

- 代码：`tools/dev/overlays/profile-patch-headless.yml` 由 11 行扩为根平面 parity 层（沿用 `setup.sh` 的 `--patch` 注入通道，未改 vendor、未改 profile 用户层）。
- 单测（真跑，`tests/host/cabinet-composition.spec.ts` 新增 3 条）：
  - 「disables exactly the coding rows…」：`loadOverlayPatches` 解析 overlay，断言禁用集合恰为 7 个编程行 + `cabinet-roster`，且每个 id 在 vendor `bundle/base`+`bundle/headless` 平面存在；`insert` 恰为 registry 一行。
  - 「states the cabinet-general persona…」：与 `cordis.patch.yml` 的 `cabinet-general` 预设对象级深比较（persona 文本、instructions 配置、skill-filesystem 配置含 `!!js` 表达式）。
  - 「a REAL headless-plane boot…」：真实 Loader boot 一个复刻 `dsh-headless` 平面的组合（`system-prompt` 用模板的 coding persona、`agent-instructions`/`skill-filesystem` 用默认值），并准备 `<repo>/AGENTS.md` + `<repo>/.agents/skills/dev-startup` + `<desk>/.cabinet-desk` 的仓形夹具；先证明无 overlay 时泄漏成立（`dev-startup` 在目录、人格含 `coding agent`），再加 overlay 证明三处泄漏消失，并用 `installLlmReplay` 跑一个真实回合断言 `agent-instructions` 不含仓根 `AGENTS.md` 标记。
  - `node checks/test/run.mjs --lane spec tests/host/cabinet-composition.spec.ts` → 7 passed。
- 反假绿对照：把 overlay 还原成修前 11 行版本重跑同一 spec → 新增 3 条全红（`expected [ 'cabinet-roster' ] to deeply equal …`、`expected [ 'dev-startup' ] to not include 'dev-startup'`、persona 深比较失败）；换回修后 overlay 全绿。
- 组合门禁口径复核：用 `checks/gates/shared.mjs` 的 `parseCordisYaml` 解析新 overlay → 12 行、`cabinet-roster` `disabled: true`、`!!js` 节点保留（Gate 08 的两条判据都满足；未跑 `pnpm verify`）。
- `pnpm typecheck` → exit 0。
- **残余风险**：(a) 未跑真实 headless one-shot（需模型凭据），本轮行为证据是「复刻 headless 平面 + replay 模型」的真组合，不是带 key 的端到端；(b) `$DSH_HOME/dev-overlay-dev-task.yml` 是 `setup.sh` 生成的副本，目录里仍是旧内容，需重跑 `bash tools/dev/setup.sh` 才会被 `pnpm dsh --profile dev-task` 注入；(c) persona/skill 配置在 overlay 与 `cordis.patch.yml` 双写，靠单测深比较防漂移——新增档位或改 persona 时必须同时改两处；(d) dev-task 根平面仍缺预设专有工具（`cabinet_ask`/`schedule_create`/`tool-present` 等，随 presets 挂载），因此它是「cabinet-general 根平面」探针，不是预设全量面；(e) `repo-live-probe` 技能文档未改口径，仍可继续用于本探针。
