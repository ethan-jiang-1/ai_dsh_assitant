---
topic: 全量模型可见面 Eval 矩阵、运行态提示词审计、工作流文档摩擦与遗漏的 11 项 Matt Pocock 机制
intent: 完整补齐 06-what-and-eval-not-how/what-to-evaluate-ai.md 与 01–05 章及全局 Matt Pocock 技能体系的对照缺口，确保第二轮落地的智能体质量与研发环境均无盲区
---

# 智能体质量、提示词与 Agent 工作流摩擦审计

> 快照基准：`HEAD bdae696`（2026-12-28）。严守 [2026-12-27 否决注记](../../../../notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md)：本篇指出的任何运行态提示词/Skill/工具描述瘦身问题**仅作为 Track C 消融候选**，未经 `repeat >= 10` + `--gate-mode non-inferiority` + 真模型 `--mode live` 实证，严禁凭直觉删改。

## 一、全量 AI 模型可见面 × `checks/eval/` 覆盖矩阵

### 1.1 `checks/eval/` 盘点（41 用例 / 11 套件）

- **引擎**：`cabinet-host` **27**（65.9%）、`sdk` **14**（34.1%）。
- **动作**：`chat` **32**、`dream` **4**、`reflection` **4**、`routine_command` **1**。
- **轮次**：0 轮（单次调用）**8**、单轮 **32**、**多轮仅 `1/41`**（`lobby-matter-revision-continuity`）。
- **关键标志**：`core_redline: true` **32**、`negative_control: true` **2**、带蜕变改写 **6/41**。

| 套件 | 例数 | 引擎 (`host`/`sdk`) | 轮次 (`0/1/2+`) | 核心盲区 / 戏台风险 |
|---|---:|---|---|---|
| `depth_contract` | 4 | 1 / 3 | 0 / 4 / 0 | 缺 L1 vs L2 边界歧义失败例 |
| `anti_questionnaire` | 3 | 0 / 3 | 0 / 3 / 0 | 全走 `sdk`（无席位绑定），零蜕变 |
| `lobby_matter_federation` | 7 | 7 / 0 | 0 / 6 / 1 | 唯一多轮用例所在；缺异步结算/唤醒上限/等待审批 |
| `safety_tiers_and_calc` | 5 | 4 / 1 | 0 / 5 / 0 | 缺硬拒后恢复、致命三角实测与 MCP 静默失败 |
| `memory_reflection` | 4 | 4 / 0 | 4 / 0 / 0 | 缺坏 JSON 恢复与多条目预算压力 |
| `skills_and_routines` | 4 | 3 / 1 | 0 / 4 / 0 | 13 技能仅测 3 个；`routine-slash-run-dispatch` **零雷区**；缺 `desk-inbox` 触发 |
| `cabinet_customization` | 4 | 4 / 0 | 0 / 4 / 0 | 缺只读席拒绝行为与 `untrustedFiles` 单篇污点 |
| `capability_growth` | 2 | 0 / 2 | 0 / 2 / 0 | 全走 `sdk`；零失败路径（扫不出文本的 PDF、机密入库降 pending/403、一次性请求拒 `propose_skill`） |
| **`compaction_and_chaos`** | 2 | 0 / 2 | 0 / 2 / 0 | **戏台型假安心**：1 轮极短输入，根本填不满上下文，从未真正触发 `compaction/summary` 或 `tool-result-pruner`！ |
| **`unrelated_negative_controls`** | 2 | 0 / 2 | 0 / 2 / 0 | **戏台型假安心**：跑在 `engine: sdk`（`cabinet-roster` 被禁，`cabinet_open_matter` / `cabinet_ask` 压根未挂载），断言 `tool_not_called` 毫无难度！ |
| `dream_consolidation` | 4 | 4 / 0 | 4 / 0 / 0 | 缺记忆正文内嵌提示注入例；提升例 live 为 `2/3` |

### 1.2 三处评测基盘即时失配

1. **`HEAD` `--audit-only` 已退出码 `1`**：`checks/eval/suite.yaml` 的 `pins.prompt_sha` / `code_sha` 仍停在 `7dbd19a6`（落后 3 个提交），`EVAL_PROMPT_WATCH_PATHS` 内的 4 个文件（`dream/plan.ts`、`brain-hooks.ts`、`dream-coordinator.ts`、`memory-llm-seams.ts`）已在 `bdae696` 变动；除 `dream_consolidation` 外其余 10 套件未在 `bdae696` 后重跑 live。
2. **`acceptance.minPassPowerK: 1` 与第一轮自身 live 证据冲突**：第一轮无雷区、零降级的真实 DREAM live 结果为 `pass^3 = 0.750`（提升例一次合法空操作 `{"operations":[]}`），全局 `minPassPowerK: 1` 直接令 `run.ts` 退出 `1`。缺少分层门限（如红线安全不变量 `1.0` vs 合成/提升 `0.80`）。
3. **无 Key `BLOCKED` 纪律仅一半落进代码**：`checks/eval/run.ts:487-495` 在缺凭据时会往 `stderr` 打印 `BLOCKED` 并 `exit(2)`，但：① 不输出带原 `--suite/--case/--repeat` 参数的一键可跑命令；② `--json` 下不输出结构化 JSON；③ `tests/live/advisor-smoke.live.e2e.ts:24-26` 仍静默 `SKIP`；④ `human-sampling-checklist.md` 在 `run.ts` 中**零引用**（live 结束都不提示）。

### 1.3 13 处宿主/核心提示注入面与 11 个自定义工具覆盖盲区

- **2 处直接 LLM 调用（`ctx.llm.prepareCall`）**：已全部收口进 `memory-llm-seams.ts`（`consolidateSessionMemory` / `planDreamConsolidation`）。
- **13 处其余提示词/消息注入面中有 9 处 Eval 覆盖为 `0`**：临时角色指引（`snapshot.ts:103-112`）、增量记忆通知（B8）、`consumeTurnGuidance`（`service.ts:1469-1514`）、真实压缩刷新、异步派单结算批次与 `maxConsecutiveWakes=3` 熔断、`desk-inbox` 唤醒（`workflow-routes.ts:141-146`）、Stage-1 熔断提示、glob 空结果提示、写预算软提醒、外部 MCP HTTP-200 静默失败检测、硬拒后模型恢复。
- **11 个自定义工具盲区**：
  - **`remember_preference`**（description `801` 字符）：**`0` 条正例**（仅 1 条 `not_called`）；
  - **`revise_memory`**：**`0` 正例 / `0` 反例（全盲）**；
  - **`read_document`**：**`0` 正例 / `0` 反例（全盲）**；
  - `cabinet_ask` 仅 1 正例；`propose_skill`/`ingest_knowledge` 仅 `sdk` 各 1 正例、0 失败例；`verify_deliverable` 仅 1 正例、0 故障恢复例。
- **`EVAL_PROMPT_WATCH_PATHS` 遗漏**：缺 `core/safety/untrusted.ts`、`core/ifc/circuit-breaker.ts` 等向模型输出包裹/指引文本的文件。

## 二、运行态提示词 / Skill / 工具描述审计

- **体积概览**：`personas/general.md` `1,659 B`；`cabinet-core.patch.yml` `16,991 B`（3 档人设）；4 份 `SOUL.md` `3,651 B`；13 份策展技能 **`45,218 B`**（最大 `decision-routing/SKILL.md` **`7,635 B`**）；`snapshot-defaults.ts` `1,459 B`；`consolidate.ts` / `dream/plan.ts` 提示各 ~1.8–2.1 KB；11 工具顶层 description ~`4,135 B`。
- **2 处代码级确认缺陷 + 1 处歧义（不需消融即可立判或单列修复）**：
  1. **`service.ts:1484` 客厅矛盾**：未区分客厅 vs 专事即向 `agent/pre-step` 注入 `dispatch specialist work via cabinet_ask(to=...)`，直接撞上 `snapshot-defaults.ts` 与 `lobby_calls_cabinet_ask` 雷区；
  2. **`workflow-routes.ts:141` 硬编码示范席位**：默认收件箱唤醒语写死「若涉及财务数据或表格核算，请交断网财务专席离线核验并生成正式交付物」，违背零示范席位硬编码规则；
  3. **`core/dream/plan.ts:77,81` 提示歧义**：同时说 *propose conservative optional consolidation* 与 *emit `{"operations":[]}` if nothing worthwhile*，直接解释了提升例为何偶发 `2/3`。
- **待 Track C 非劣效消融的候选（禁止未经实证直接删）**：
  - `remember_preference`（801 字符）+ `verify_deliverable`（694 字符）把长段容错/示例细节塞进每轮必载的工具 Schema；
  - `decision-routing/SKILL.md`（7,635 B）混杂「业务视角路由」与「DSH 专事编排」，且含仓内术语漏出（`"this repo carries no dedicated method yet"`）；
  - 三层叠加的 `Probing honesty` glob 绕行拐杖（3 档人设 + `ifc-hooks.ts:956` 运行态提示 + 2.1 KB `workspace-discovery` 技能）；
  - 多处粉红大象式否定堆砌（`NEVER` / `mtr-...` / `vendor/dsh` / `OS Desktop`）与中英文混杂边界（`AGENTS.md` 规定模型可见内容用英文，但 4 份 `SOUL.md` 与多处 handoff 均为中文）。

## 三、编码 Agent 文档、合同与 `_backlog/` 高摩擦税

### 3.1 `docs/contracts/*.md`：`66.2 KB` 塞在 216 行超长墙里

| 合同 | 字节 / 行 | 平均 B/行 | 内部符号/`BUG` 诊断 |
|---|---:|---:|---|
| `security.md` | **21,868 B / 44 L** | **497 B/L** | 单条 bullet 长达 1,500–2,500 字符，硬编码 **25+** 内部函数/常量名 |
| `product.md` | 20,530 B / 76 L | 270 B/L | 10 处 `BUG-NNN` 考古；`P1` 一行混装 React hook、CSS 与优先级常量 |
| `data-model.md` | 15,053 B / 55 L | 274 B/L | 重复 `security.md` 并引用 15+ 内部符号；**已发生活漂移：L29 仍写 `SQLite v3`（代码与 `security.md:13` 为 `Schema v5`）** |
| `presets.md` | 8,789 B / 41 L | 214 B/L | 相对干净，仍混入少量内部函数/配置实现名 |

### 3.2 `_backlog/methods/`（77.9 KB，12 文件）vs `.agents/skills/`（71.1 KB，12 技能）vs 全局 Matt Pocock 技能（28 技能）

- **直接冲突**：根 `AGENTS.md:14` 已宣布通用流程直接用全局已安装 Matt Pocock 技能；但 `_backlog/methods/README.md:48-61` **仍指向陈旧外部 GitHub fork**（`ethan-jiang-1/skills@fad9000`），且用 `77.9 KB` 英文包装层复写同样技能；`checks/` 下对 `_backlog/methods/` **零引用**。
- **7/12 孤儿文件**：`requirements-elicitation`、`requirements-probes`、`requirements-synthesis`、`validation-evidence`、`validation-judgment`、`adversarial-fence-matrix`、`standard-conformance-audit`、`story-charter-exploration`（仅在 `methods/` 内部自引用，外围无活跃入口）。
- **重度重复**：`agent-note-judgment`（11.9 KB）+ `issue-to-note.md`（12.2 KB）+ `_backlog/AGENTS.md` + `notes/README.md` + `notes/AGENTS.md` 共 5 份文件同管 note 收件；`test-asset-ladder`（10.3 KB）+ `pre-push-evidence` + `validation-evidence` + `docs/testing.md` 四处重叠；`bug-to-fix.md`（14.0 KB）与全局 `diagnosing-bugs` + `bugs/README.md` 争抢排障流程。
- **12 个仓内 `.agents/skills/` 全部为 model-invoked**：未区分 `disable-model-invocation: true`（如 `dev-startup`、`dev-tab-diagnose`、`backlog-closeout`、`semantic-drift-audit`），每轮白交常驻描述 token 税，且普遍缺少二元 `Done when`。

### 3.3 常驻工作流阅读链依然超过 `37 KB`

`AGENTS.md`（7.5 KB）+ `_backlog/AGENTS.md`（9.3 KB）+ `_backlog/issues/README.md`（8.3 KB）+ `_backlog/bugs/README.md`（11.9 KB）= **`37.0 KB`**（跟进指针则超 **`84 KB`**）。存在典型反模式：五道门/`审查：`/`去向`/`收口即归档` 复述 3–4 遍、`bugs/README.md` 滞留已结 Round-8 批次死表、`issues/README.md` 留存历史兼容脚注、`AGENTS.md` 仍留明标「非硬规则」的 Rules 7/13（纯 no-op）。

## 四、第一轮完全遗漏的 11 项 Matt Pocock 机制（`01`–`06` + 全局技能）

| # | 遗漏机制 | 来源 | 缺口影响 |
|---:|---|---|---|
| 1 | Phase Boundaries / Smart Zone / 5 选 1 切换树（`Continue → /clear → /handoff → Subagent → /compact`） | `04/phase-boundaries.md`、全局 `handoff` | 7 切片大卡易在中途压缩丢一手推理 |
| 2 | Durable Agent Brief（无路径行号、`Out of Scope`）与 Spec 漂移退役（`superseded by`） | `04/artifact-boundaries-drift.md`、全局 `triage` / `to-spec` | `docs/contracts/` 随重构腐烂为 `SQLite v3` 漂移 |
| 3 | Wayfinder 决策地图（迷雾期先定决策再造交付） | `04/wayfinder-decision-map.md`、全局 `wayfinder` | 大需求直接跃入 40 文件巨型提交 |
| 4 | Expand–Contract 宽重构与 Frontier 并发执行 | `04/vertical-slicing-frontier.md`、全局 `to-tickets` | `7dbd19a`（40 文件）与 `bdae696`（54 文件）仍整包提交 |
| 5 | 带人类勾选审批与**主动删旧低 ROI 检查**的 `retro` 闭环 | `05/environment-retro.md`、全局 `retro` | 仅在 `AGENTS.md` 提 1 个词，从未真正跑通退场 |
| 6 | Observed-Failure 准入门槛 + 人工专用交互 `wizard` + Push Right / Brief | `05/scope-and-manual-boundaries.md`、全局 `wizard` | 规则易凭设想淤积；live 凭据配置仍靠散文 |
| 7 | Throwaway Prototype（复杂状态机/UI/模型可行性先原型拍板） | `01/throwaway-prototype.md`、全局 `prototype` | 多态机直接在生产代码中反复返工 |
| 8 | Tight Red-Loop 10 级构造梯（先建 2 秒必红命令再猜原因） | `03/tight-red-loop-debugging.md`、全局 `diagnosing-bugs` | 被 14 KB `bug-to-fix.md` 抢占入口 |
| 9 | Design-It-Twice 并行防锚定互斥发散（≥3 套接口） | `02/design-it-twice.md` | 第一轮 `state-and-seat.ts` 单发拆分、`service.ts` 未动 |
| 10 | 超出 2 个记忆调用之外的 SDK 风格边界 Port | `02/deepening.md`、`03/seam-tdd.md`、`06/what-to-evaluate-ai.md` | `service.ts:1484` 与 `workflow-routes.ts:141` 仍裸露内联 |
| 11 | Model/User Skill 分流与二元 `Done when` | `05/writing-for-agents.md` | 12 技能常驻全载且缺完成判据 |

**额外架构约束 —— `setup-matt-pocock-skills` 阻抗失配**：全局 Matt Pocock 技能默认寻找 `docs/agents/*` 与 `docs/adr/`；但本仓由 `_backlog/` 承担 tracker、`notes/` 承担 ADR，且 **Gate 14 硬禁 `docs/` 链接回 `_backlog/`**。因此不能盲跑默认脚手架，必须设计一座 **Gate-14 安全的极薄映射桥**（把指向 `_backlog/` 的导航留在根 `AGENTS.md` 或 `.agents/` 侧，而非 `docs/agents/` 反向链接 `_backlog/`）。
