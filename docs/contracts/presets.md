# 三档能力预设与外挂边界契约（V2）

> 组合真源：[`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml`](../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) 与 [`packages/dsh-smart-assistant/patches/executive-shell.patch.yml`](../../packages/dsh-smart-assistant/patches/executive-shell.patch.yml)，由 Gate 4 与 Gate 8 机械强制。

## 一、三档物理隔离矩阵

| 能力面 | `cabinet-general`（综合协调） | `cabinet-external`（情报外联） | `cabinet-sealed`（内密核算） |
|---|---|---|---|
| `tool-fs` + `tool-fs-search` | 有（受同步守卫约束） | 有（严锁授权与非机密路径） | 有（仅授权目录与交付区） |
| `tool-web`（公网检索/抓取） | 无 | **有** | **物理无** |
| `tool-bash` / `tool-pwsh` | 无 | **物理无** | **默认物理无**（仅离线 `cabinet_calc`） |
| `tool-schedule` / `tool-ask-user` | **有**（已收起 `command-goal` / `tool-goal` / `command-compact`） | 无 | 无 |
| `tool-todo` / `tool-present` | **有** | **有** | **有** |
| `session_recall`（内置 `ctx.sessionQuery`） | **有**（外源自动打污点） | **物理无** | **物理无** |
| `cabinet_ask` / `cabinet_open_matter` | `cabinet_ask` 按 `canDispatch`（主理人客厅物理隐藏，专事/分话题/非主理人席可用）；`cabinet_open_matter` 仅主理人客厅/分话题 | 无 | 无 |
| `tool-subagent` | `spawn`（禁配 `agentPreset`） | `spawn`（禁配 `agentPreset`） | `spawn`（禁配 `agentPreset`） |
| `propose_skill` / `ingest_knowledge` | 全档非 `ephemeral` 根会话挂载（受 Lite-IFC 与静态 Linter 约束） | 同左（禁入库 `confidential`） | 同左 |

> 若上游宿主仍提供全局 `tool-working-directory`，Gate 4 强制三档统一禁用。

## 二、核心闭包与可选外挂红线

- **核心零非闭包实验包**：bundle patch 仅引用 `vendor/dsh` `base` / `web-app` 闭包内插件；严禁写入 `dsh-tool-session-query`、`browser-use`、`voice-input-bundle`、`directory-picker` 或把 `office-kit`/`skill-office` 冒充工具写进预设 `plugins:`（Gate 8 硬守）。
- **可选浏览器扩展**：独立 overlay 成对挂载于隔离组内，硬锁 `mode: 'launch'`（`--isolated` 空白实例），严禁 `attach` 日用 Chrome。
- **Host 拆行与 Headless fail-closed**：
  - Web 专有 `cabinet-roster` 在 [`packages/dsh-smart-assistant/headless.patch.yml`](../../packages/dsh-smart-assistant/headless.patch.yml) 显式 `disabled: true`。
  - 该 overlay 同时将默认预设设为 `cabinet-general`、替换人设并禁用编码行；若运行含 `headlessStartup` 却缺少上述任一证据（含 `loader` 或 `system-prompt` 缺失），全局工具护栏 fail-closed 拒绝所有工具调用。
  - 编码行按包名识别改名 row id；共享子代理包仅 `tool-subagent-fork`（或 `provider: fork`）算编码行，显式 `spawn`/`acp` 实例允许，缺失或畸形 config 一律 fail-closed。
  - 所有非 `cabinet-*` 上游预设在 Web 组合中禁用；运行时显式非 cabinet 预设归类 `ephemeral`，不回退成主理人分话题。
  - 通用 persona 唯一可编辑源：[`packages/dsh-smart-assistant/personas/general.md`](../../packages/dsh-smart-assistant/personas/general.md)（经 `pnpm gen-personas` 生成）；overlay 遵循整块替换语义（见 [`product.md`](product.md)），仅限新建 profile。

## 三、常驻上下文预算与模型体验账本

| 注入项 | 预算 / 机制 | 缓存与隔离策略 |
|---|---|---|
| 冻结热记忆头（`cabinet:brain`） | 总上限 **14,000 chars**（`SOUL` ≤ 3,500 · `USER.md` ≤ 2,500 · `shared/MEMORY.md` ≤ 3,000 · 席位 `MEMORY.md` ≤ 3,000 · 承诺 ≤ 1,500 · 词法摘要 Top 5） | 每根会话首轮冻结一次（不含逐轮时间戳），保持 LLM Prompt Cache 前缀稳定（B8）；`origin === 'subagent'` 跳过注入（B6） |
| 策展英文技能目录（`presets/assistant/skills/`） | 全英文目录按 `capabilities.skills.mode`（`scoped` / `all`）与 `metadata.tiers` / `metadata.seats` / `metadata.requires-tools` 过滤热刷新注入 `<available_skills>`（显式 `tiers`/`seats` 为空或含未知 tier 时整条拒绝加载；目录或 `SKILL.md` 为软链一律拒读）；共享技能住 `<cabinetHome>/skills/`（rank 300），席位私有住 `<cabinetHome>/advisors/<id>/skills/`（rank 260） | Preset 级仅扫 `<dshHome>/skills`（禁挂 `cabinet/skills`，Gate 4 硬守）；策展正文受 Gate 16 纯英文校验，卸载自动撤销 |
| 宿主注入与向下裁剪工具 | 全档挂 `read_document`、`kb_search`（惰性 `node:sqlite` FTS5 缓存于 `dshCachePath('cabinet', 'kb-index.db')`，零第三方包）、`verify_deliverable`、`propose_skill`、`ingest_knowledge`；`cabinet_calc`（`external` 禁开）与 `session_recall`（仅 `general` 可开）按 `capabilities.tools` 绑定；`primary` 席另挂 `remember_preference`、`revise_memory`、`cabinet_open_matter`；`fsMode: 'read-only'` 与 `disableNativeTools` 经原生工具裁剪隐藏 schema 与对应提示段 | 物理天花板由 Host + Gate 4 双重保证，插件卸载自动清理 |
| 工作台隔离与推理档位 | 三档指令边界声明 `projectRootMarkers: ['.cabinet-desk', '.git']`，`includeDefaultRoots: false`；`reasoningEffort` 经原生模型选择与子代理选项生效，`maxTokens` 经请求前钩子生效（`primary` 默认 `low`，尊重非思考模型 `off` 与显式模型选择） | 杜绝 dev 仓根 `AGENTS.md` 与研发技能泄漏进运行态幕僚，保障前台响应速度 |
| B8 增量记忆同步 | 活记忆更新推进 `memoryRev`，下一轮附加 `≤ 400 chars` 的 `系统通知`（`& ContextFormed`） | 不改写首轮冻结前缀，保持 Prompt Cache 命中 |

## 四、关键决策与已否决路线（唯一正本在 `notes/`）

- **预设与上下文决策正本**：[三档物理隔离与 V2 切代](../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md) · [桌面记忆体验重构与 DREAM 可恢复跨会话整理](../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md) · [幕僚显性蓝图包、DSH 原生能力裁剪与一等知识库架构](../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) · [升级 DSH 0.2.2 架构边界与分发版本 0.3.0](../../notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md) · [无菌工作台 `.cabinet-desk` 与首轮冻结记忆头](../../notes/implemented/feature/2026-11-28-personal-agent-progressive-cabinet.md)
- **已否决禁区（重提前先读重启条件）**：[直接拼装社区高星第三方插件进入核心闭包](../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)
