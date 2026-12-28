---
topic: 采纳 06-what-and-eval-not-how 与已安装 Matt Pocock 技能体系的本仓精准映射：留什么、反什么、换什么
intent: 逐项核对 Matt 思想包与本仓既有资产及 notes/rejected 禁区的契合与冲突，明确与全局已安装 Matt Skills 的协同分工，提炼四根可真正改变仓库行为而非再叠规则墙的采纳杠杆
---

# `06-what-and-eval-not-how` 与 Matt Pocock 技能体系的本仓映射

核心方程：**可靠系统 =（领域概念与 Schema + 公开 Seam 边界 + 硬不变量与不可糊弄的验收/Eval）+ AI 自治的局部实现与算法**。

## 一、必须保留、绝不推倒的本仓真资产

本仓不是一张白纸，以下两类资产与 `06-what-and-eval-not-how` 方程高度吻合，应原样保留：

- **高水准的 Layer 2 编排接线与确定性底座**：`RealCabinetHarness`、`dsh-llm-replay`（强制 `assertConsumed()`）、归一化不动点 `scenario-transcript`、`/dsh/` 反代下的 `cdp:journeys`（J1–J12）以及 `walk:dirty` 多视口几何不变量——这正是 `what-to-evaluate-ai.md` 要求的第 2 层（编排接线层）黄金验收设施。
- **真正守住物理边界与安全不变量的机械门禁**：Gate 1/2/3/4/5/7/8/12（纯核零 `@deepseek-ai/*`、三档物理隔离、`vendor/dsh` 只读、双端 `tsdown` 新鲜度、raw-fs 与 fail-open 棘轮归零、双 home 与 `runtime/e2e/` 隔离）——这正是 `cut-the-how.md` 所倡导的「机械规则落成会报红的确定性检查」。
- **经验证正确的 `notes/rejected/` 否决禁区**：继续坚守 [重型外部 Eval 框架 / 覆盖率 KPI / CI retry / 未校准 VLM PR 门](../../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)、[文档词数与数量硬门禁](../../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md) 以及 [机械剥号与同模型辩论证伪](../../../../notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md)。这些立场与 Matt 反对重框架和形式主义的精神一致。

## 二、明确不照搬与反“讽刺式采纳”红线

- **头号反模式（禁止“用重流程去采纳反重流程思想”）**：绝不为了采纳 `06`，再新增第 18 道机械门禁、再写一份 `20 KB` 新宪章、再造新 commit trailer，或在 `.agents/skills/` 里把全局已安装的 Matt Skills 复制重写一遍。
- **不引入双套导入边界工具**：不额外安装 `dependency-cruiser` 与现有 Gate 01 + `clientDomainGraphProblems` 并行双检；若未来需要收紧入口规则，统一扩展现有 TS AST 门禁核。
- **不搞大爆炸重写**：不一次性拆翻 `src/core/` 全部 `653` 个导出或重写 `216` 个测试文件；所有结构治理走 **Strangler 渐进法 + Expand–Contract**，先卡住增量、再单点深切试点。

## 三、全局已安装 Matt Pocock Skills 与仓内 `.agents/skills/` 的协同分工

用户环境已安装整套全局 Matt Pocock 通用工程技能；仓内 `.agents/skills/` 只应承载**本仓专有领域运维技能**，消灭双份规则与上下文税：

| 研发阶段 / 职责 | 由谁接管 | 明确边界（防重叠） |
|---|---|---|
| 需求澄清、前沿追问与术语建档 | 全局 `grilling` / `grill-with-docs` / `domain-modeling` | 产出的领域术语进极薄 `GLOSSARY.md`（零实现细节）；决策理由仍按本仓规矩进 `notes/`，不另立第二套 `docs/adr/` |
| Behavioral What 规格、切片与一次性原型 | 全局 `to-spec` / `to-tickets` / `prototype` / `wayfinder` | Spec 与 Ticket 只写行为差量、失败路径、Schema/硬不变量、附权衡 Seam 与 `Out of Scope`，剥离易过期文件路径/行号 |
| 深模块设计与热点预重构 | 全局 `codebase-design` / `improve-codebase-architecture` | 用于大改动前 Prefactoring 或选定痛点深切，不再拿“找碎小文件”过滤大 God Service |
| 垂直切片 TDD 与 2 秒必红排障 | 全局 `tdd` / `diagnosing-bugs` | 修 Bug 先立 2 秒必红信号再猜根因；新增行为在预确认公开 Seam 上先红后绿，深切后 Replace-Don't-Layer 删旧浅测 |
| 日常双轴并行审查 | 全局 `code-review` | 物理隔离 fresh-context **Spec 轴 × Standards 轴（+12 条 Fowler 坏味道）**，对照极薄 `CODING_STANDARDS.md` |
| 高危安全/并发 4 枪证伪 | 仓内 [commit-adversarial-review](../../../../.agents/skills/commit-adversarial-review/SKILL.md) | **与 `code-review` 互补**：仅在触及 `core/{ifc,knowledge,verify}`、并发协调器、`host-fs-gateway` 或 P0/P1 时追加 4 枪证伪 |
| 复盘与 Agent 文档瘦身 | 全局 `retro` / `writing-for-agents` / `handoff` / `pr` | 坎坷会话后跑环境复盘（**只提候选，经人勾选批准再落地，并主动提议撤除低 ROI 旧检查**）；定期剪枝常驻文档 |
| 本仓专有运维与定制 | 仓内 `.agents/skills/` 其余技能 | `dev-startup`、`dev-tab-diagnose`、`cabinet-customization`、`client-ui-contribution`、`repo-live-probe`、`report-bug`、`backlog-closeout`、`agent-note-judgment` 等，只管 DSH 插件独有约束 |

## 四、真正能“根本改观”的四根杠杆

### 杠杆 1 · 流程换轨（左对齐 + 右隔离裁判 + 减法复盘）

1. **停办运动式静态读码百卡审计**：把工程注意力从“一轮开 70 张 `audit` 卡打补丁”转回“每次需求/大改在左端把 What、失败路径与 Seam 钉死”。
2. **补齐两张极薄真源文档（替代散落在 183 KB 文档里的隐性规则）**：
   - `GLOSSARY.md`：只收核心领域名词（`Seat` / `Primary` / `Matter` / `Dispatch` / `Deliverable` / `Provenance` / `Receipt` / `Taint` / `Dream` 等）及 `_Avoid_` 禁词，零实现细节。
   - `CODING_STANDARDS.md`：仅收工具查不了的判断型审查标准，供低上下文压力的 `code-review` Standards 轴读取（不往常驻 `AGENTS.md` 里灌）。
3. **日常双轴隔离审查 + 高危 4 枪证伪分层运行**：日常非琐碎改动用 fresh-context `code-review`（Spec × Standards + 12 Fowler 坏味道），彻底补上结构坏味道防线；高危面叠加仓内 `commit-adversarial-review`。
4. **真减法 `retro`**：坎坷会话结束后按证据输出环境改进候选（导航、真咬合检查、判断规范、文档瘦身、撤除误报/低 ROI 检查），**先经人类勾选批准再落地**。

### 杠杆 2 · 硬功夫止血（卡死导出膨胀 + Seam-First TDD + 单点热点深切）

1. **先卡增量，不急于全仓翻修**：新增行为测试只允许穿过公开 Seam（不再新增只为测试存在的 `core/index.ts` 值导出，也不再新写直插 `src/host/*` 或 `src/client/*` 私有文件的脆测试）；重切完成后执行 **Replace, Don't Layer** 删除被覆盖的旧浅测。
2. **修 Bug 纪律换轨为 2 秒必红先于猜原因**：把“先造单命令确定性必红信号，确认红灯再定位并写 Seam 回归测”变成硬习惯；缺 Seam 的地方把“缺 Seam”本身记为架构问题。
3. **打破 `261226` 零候选盲区，做 1 个真 L1 热点深切试点**：对准 `M8=35` / `M9=27` 的最高痛点，以 fresh-context `improve-codebase-architecture` + `Design It Twice`（至少 3 套互斥接口设计）做单点重切试点，用实际逃逸率下降验证效果。两个头号候选：
   - **候选 A（直击 `M8` + `M9`）**：`matter` / `dispatch` / `deliverable` 跨层状态与归属单源模型（消除宿主、客户端与存储之间的多头投影）；
   - **候选 B（直击改频 Top 2）**：`host/routes/state-and-seat.ts`（近 200 次改频 #1，`47`）+ `host/service.ts`（`1,733` 行 / `82` 公共方法，改频 #2，`41`）的公开 interface 收窄与职责拆解。

### 杠杆 3 · 大减法（给 183 KB 文档、47% 仪式税与可伪造护栏消肿）

按 `writing-for-agents` 的 no-op 测试、环境缓存测试与正向完成判据，向人类呈报可勾选的减法清单：

- **常驻上下文瘦身**：大幅剪枝 `AGENTS.md`（`14.0 KB`）与 [docs/testing.md](../../../../docs/testing.md)（`44.5 KB`），把判断型审查细则迁出到 `CODING_STANDARDS.md`，把历次 `BUG-xxx` / `Round-N` 历史补丁叙述迁回归档与 `notes/`，把 `docs/contracts/*.md` 还原为稳定耐久的 Behavioral What。
- **仪式提交税减法**：逐项评估并呈报人类勾选是否改造/精简三类高频低产仪式——
  1. `_dist/安装手册.md` 随每次小改强制刷新的触发时机（全史改频 `76` 次）；
  2. [suite.yaml](../../../../checks/eval/suite.yaml) 纯 SHA pin 刷新是否脱离主线日常提交（避免大量纯 `chore(eval)` 噪音提交）；
  3. [commit-evidence.ts](../../../../tools/maintenance/commit-evidence.ts) 的 4 个可伪造 trailer 与 Gate 13–16 中的低 ROI 词法检查（遵循 [docs/policy.md](../../../../docs/policy.md) §二.6 三处同步规程与 [triggers.md](../../../triggers.md) 的 kill criterion）。

### 杠杆 4 · 智能体质量重塑（严格按 `what-to-evaluate-ai.md` 拆清三层 + LLM Seam + 真模型门）

1. **严格划清并独立汇报三层验收**：
   - **Layer 1 确定性逻辑**（解析、Schema、状态机、IFC、算术核验、路径围栏）→ Seam-First TDD + 现有静态门禁；
   - **Layer 2 编排接线**（工具注册、槽位、压缩栈、`dsh-llm-replay` + `cdp:journeys`）→ 现有集成夹具与轨迹回放（**明确只为接线背书，不替模型行为背书**）；
   - **Layer 3 模型概率行为**（路由/分流、反问卷、工具选择、记忆巩固、DREAM 整理、技能提案）→ 独立真模型行为评测门。
2. **抽出两道 SDK 风格具名 LLM Seam**：把散落在协调器里的通用 `llm.prepareCall` + `stream` 收敛为具名、可单测近侧解析也可独立评测远侧的模型边界：
   - 自 [brain-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 抽出 `consolidateSessionMemory(input)`；
   - 自 [dream-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts) 抽出 `planDreamConsolidation(input)`（同时补齐目前为 `0` 的 DREAM Eval 集）。
3. **建立不可糊弄的 L3 真模型一手证据规则**：凡修改提示词、技能、路由规则、后台巩固或 DREAM 逻辑，必须给出真模型 `--mode live` 一手回归记录（模型版本、原始输入、输出与判读）；**环境缺真实 LLM API Key 时，一律显式声明 `BLOCKED` 并交付一条可直接运行的评测命令交由人类实跑，严禁用 `--mode replay` 或刷 SHA pin 冒充模型层通过**。
4. **人工抽验清单 + 真实 `runtime` Trace 回流**：为语气、品味、“结构全对但回答不好”等维度维护短小人工抽验清单；打通从真实使用会话（`pnpm diagnose` / `runtime` 报错）回流成新 Eval 用例的闭环，扭转 `source: runtime = 0` 的空转状态。
