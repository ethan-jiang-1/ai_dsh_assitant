---
topic: 261214-single-agent-harness-borrowing
intent: 对照 ai_dev_harness_testing（single-agent-engineering 主线及上游交付物）与 DSH 原生能力，逐项评估生产态 Harness 与运行态插件 Harness 可借鉴方案及禁用边界
opened: 2026-12-14
source_knowledge: ai_dev_harness_testing/40-for-coding-agents/single-agent-engineering/BRIEF.md & probes-and-gates-map.md (及 MODEL.md / RE-01..51 上游交付物)
---

# `single-agent-engineering` 双系统借鉴评估矩阵（结合 DSH 原生与历史漏虫）

> 前置基线、568 缺陷取证与 `vendor/dsh` 原生能力审计见 [261214-repo-context-bug-forensics-and-dsh-native-audit.md](./261214-repo-context-bug-forensics-and-dsh-native-audit.md)；研究总入口见 [README.md](./README.md)。

---

## 一、评估口径与五档裁决标准（A–E）

以 `ai_dev_harness_testing/MODEL.md` 与 `ai_dev_harness_testing/40-for-coding-agents/single-agent-engineering/`（`README.md`、`BRIEF.md`、`probes-and-gates-map.md`）为核心脉络——**四拍工程模型（Build → Constrain → Verify → Defend）**加上**Probe（呈证/报告）与 Gate（硬裁决）分权**——对每一项机制先问三个问题再给裁决：

1. **它打中了我们哪一类历史漏虫或源码实审缺口？**
2. **`vendor/dsh`（`dsh-v0.2.2-rc.5`）是否已提供原生组件/接口可直接接管？**
3. **是否触碰既定 ADR 否决边界（见 [2026-11-29 否决重框架/KPI/VLM门](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)、[2026-11-27 否决重包](../../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md) 与 [checks/gates/commit-safety.ts](../../../checks/gates/commit-safety.ts) 闭集门）？**

裁决标签定义如下：

| 档位 | 含义与行动原则 |
|---|---|
| **A · 零成本 DSH 原生解锁** | 原生包或 hook 已存在本仓源码/依赖中，无需新增包也不改 `vendor/dsh`，只需接线或补齐配置/门禁 |
| **B · 高杠杆轻量补齐** | `vendor/dsh` 原生能力确有覆盖盲区，但命中本仓 568 漏虫核心根因，适合在 `src/host/`、`src/core/`、`checks/`、`tests/` 加薄层 |
| **C · 夜间池 / 试点探索** | 有独特杀伤力但初始误报高或耗时较长，必须先放 Nightly / `WARN` / 离线基准池（加 triage 上限），**严禁直接阻断 PR** |
| **D · 本仓已达标** | 本仓现有设计已对齐甚至领先外部知识库建议，守住不回退、防止“反简化退化”即可 |
| **E · 明确不借 / 禁入** | 违反本仓技术栈、触犯 ADR 否决线、或收益低于维护代价 |

---

## 二、四拍全景 × 双系统 × `vendor/dsh` 原生对照总表

| 工程节拍 | 知识库核心条目（`single-agent-engineering` & `RE-01..51`） | 命中面 | `vendor/dsh` 原生现状 | 本仓现有对照 | 裁决 |
|---|---|---|---|---|---|
| **Build** | 1. 数据阶梯 + `DSL-Bench`（关键词 `<=8`、嵌套 `<=3`）+ 一数多跑（`RE-51`） | S1 研发 | `cordis.patch.yml` 与 YAML 配置驱动 | YAML 蓝图 + 31 YAML Eval 套件，缺“一数多跑”统一驱动 | **B** |
| **Build** | 2. **Lossy Printer（有损边界还原器）**：同时核对内部状态与真实渲染入模文本（`RE-51/03`） | S1 研发 | `dsh-session-log-export` 提供 `formatSessionMarkdown` | 有 `cabinet:preview-prompt` 但未做渲染/截断边界对拍 | **A + B** |
| **Build** | 3. 大文件拆瘦（15 步拆 `17k` → 19 模块，输入 token `-82.9%`）与 `1500 LOC` 单体警告（`RE-51/06`） | S1 研发 | 无强制 | `diagnose-core.ts` 1,890 行、`service.ts` 1,409 行、`dispatch-coordinator.ts` >1,600 行 | **B / C** |
| **Build** | 4. `AGENTS.src.md` 因果剥离瘦身（`Stress-test & Strip`，`RE-02/07`） | S1+S2 | `vendor/dsh/scripts/verify-skill-invocation-metadata.ts` 可只读借鉴 | 文档字节预算门已存在，缺**因果剥离验证**机制 | **B** |
| **Constrain** | 5. **仓根目录闭集 + 机械门禁负控（Probe-Gates）+ 棘轮基线** | S1 研发 | `vendor/dsh` 独立门禁体系 | Gate 11 + `probe:gates`（23+ 负控）+ 两份棘轮基线 | **D · 已达标** |
| **Constrain** | 6. **Green-CI 吞错检测**：`arXiv:2612.02421` 45–50% 坏 narrowed catch 绕过 linter（`RE-01`/`RE-21`） | S1+S2 | `vendor/dsh/docs/defensive-patterns/` 给出防吞错模式 | **重灾区**：6 协调器大量 `.catch(() => {})` / 回退主席 / `{ok:false}` | **B（重优先）** |
| **Constrain** | 7. **三区物理写边界 & Parse-Once + 白名单投影**（`Markdown Is Not a Firewall` `98.2%→90.9%`，`RE-51/05` / `RE-31/02`） | S2 运行 | `tools/pipeline`、`mcp-client`、`subagent` | `ifc-hooks` + `src/core/ifc/`，但 `subagent` 降级为 `'overflow-allow'` | **B** |
| **Constrain** | 8. **工件零模型 Linter（Gate 07）**：`additionalProperties: false`、hint 冲突、Jaccard `>0.80`（`RE-12`） | S1 研发 | `dsh-tool-testkit` 在上游存在、未引入 | `oxlint --type-aware` 强在 TS，未深度 lint `SKILL.md`/工具 schema 语义冲突 | **A + B** |
| **Constrain** | 9. **Ring 2 零 LLM 确定性熔断器** + 原生工具超时激活（`RE-21/06`） | S2 运行 | `agent/pre-step` `{ kind: 'reject' }` + `guard/timeout-policy` | `timeout-policy` 已挂但工具未设 `timeoutMs`；`repeat-tool-reminder` 仅限精确同参 | **A + B** |
| **Verify** | 10. **防空跑、`|` 管道屏蔽防御、五级测试阶梯与三重 SHA / Minefield Eval** | S1 研发 | 原生测试套件支撑 | `checks/test/run.ts` + 五级阶梯 + `checks/eval` 31 样本 + 离线 Judge 校准 | **D · 已达标** |
| **Verify** | 11. **`dsh-llm-replay` Cut-Point 切片重放 + 三臂证伪（`FAIL→PASS→FAIL`）**（`RE-21/05`, `RE-31/05`） | S1 研发 | `@deepseek-ai/dsh-llm-replay`（Cut-Point + `childFiles` + `assertConsumed()`）**已在 `devDependencies`** | 多数单测仍在手写 stub，真实端到端依赖手动/真浏览器，缺少低成本行为切片库 | **A（首选）** |
| **Verify** | 12. **Compaction 压缩悬崖专测 & Eval 压缩解禁**（`RE-12 Gate 02`、`Compact-Bench`、`ARCBench`） | S1+S2 | `compaction-basic` 已挂载三档，`compaction/summary` 事件已提供 | `harness-adapter.ts:362-364` **显式禁用了压缩**；`brain-hooks` 未订阅 `compaction/summary` | **A + B** |
| **Verify** | 13. **三腿 MCP 契约与 HTTP-200 `partial_success` / `quiet_value` 测试**（`RE-12 Gate 01`, `RE-21/03`） | S1+S2 | `mcp-client` 只认 `isError: true`；`tool-testkit` 未引入 | `BUG-653`/`655`/`663` 刚踩完同类参数键与动词漏表 | **A + B** |
| **Verify** | 14. **Dual-Track PBT（`fast-check`）与离线 trace FO-LTL（`AgentLTL`）不变量**（`RE-31/03`, `RE-41/01`） | S1 研发 | `@deepseek-ai/dsh-session-snapshot` + `dsh-session-log-export` 已就绪 | 尚未系统引入，且 `RE-31/03` 显示初始误报 70–87%，适合隔离夜间池 | **C（Nightly）** |
| **Verify** | 15. **增量变异测试（`stryker-js --incremental`）+ 精确写计数断言**（`RE-31/01`, `RE-31/07`） | S1 研发 | `@deepseek-ai/dsh-session-snapshot` | 严格区分于被否决的“覆盖率 KPI”，只做夜间断言硬度抽检与写计数验证 | **B / C** |
| **Defend** | 16. **PoC-Only 缺陷接诊、SBTM 探索宪章、Holdout 与 Probe→Gate 升降级 SLA**（`RE-01/07`, `RE-02/06`, `RE-03/05-06`） | S1 研发 | `probes/` 目录分层已存在 | 已有 `BUG-NNN` 与 `261214` 围栏矩阵，缺 PoC-Only 可重放最小门槛与定时收割机制 | **B** |
| **Defend** | 17. **运行态协调器幂等状态机 + 真实 `AbortController` + 有界回报信封**（`RE-21/05`） | S2 运行 | `subagent` 原生支持 `AbortSignal`；原生调度有目录查询 | 协调器存在先发通知后写盘、未持中断柄、无界拼接全文回传 | **A + B** |
| **Defend** | 18. **Eval 低预算精细门：Gate 04b `temp+seed`、`NOT TESTED` 独立分母、Rubric 否定预检**（`RE-11`, `RE-22`） | S1 研发 | `checks/eval/` 自有运行器 | 已有 `repeat>=3`、Baseline Calibration，缺 `seed`、`NOT TESTED` 分母约束与 Rubric 前检 | **B** |
| **边界** | 19. **重型 Eval 框架、数字覆盖率 PR 卡口、VLM 阻断、C/Rust BMC、Direct-Refine 自动调分** | 全部 | — | 与 `notes/rejected/` 冲突或跨生态无效、或实证负收益 | **E · 不借** |

---

## 三、系统 1（生产/研发态 Harness）十大高杠杆借鉴

> 排序兼顾“直接命中 568 缺陷高频根因”与“优先利用 DSH 原生及现有体系扩展”。

### S1-01 · 协调器“吞错 / 静默回退 / 空完成 / 先副作用后持久化”静态结构门禁 `[B]`
- **来源依据与分母**：`RE-01` & `RE-21` 引用 `arXiv:2612.02421` 指出，常规 Linter 与类型检查绿灯下，仍有 **45%–50%** 的“坏 narrowed catch / 吞错模式”能轻松通过；`tau2-bench#499` 则证明异常吞咽可直接抹掉整个故障面。
- **命中我方漏因**：直接瞄准本文前置取证揭示的 **漏因 1 & 漏因 5**——如 `routine-coordinator.ts:147,203-214,225,248,276,298,472-489`、`dispatch-coordinator.ts:265-267,492,1072,1156`、`seat-lifecycle.ts:424-430`、`matter-coordinator.ts:424-445,858,864-880`。
- **DSH-First 落地方案**：先对照 [vendor/dsh/docs/defensive-patterns/README.zh.md](../../../vendor/dsh/docs/defensive-patterns/README.zh.md) 整理本仓宿主协调器“不可吞错 / 不可降级回退主席 / 先落盘再派发外部动作”三条不变量；先在 `checks/gates/` 以**`WARN` 试用 + 基线豁免清单**方式上线扫描 `.catch(() => {})`、静默替换完成态、与非 `isError` 工具错误回传（对齐 `RE-21/04` `IAL-Scan` 80% 初始误报教训，先清洗真阳后升硬门）。
- **负控验证法**：纳入 `pnpm probe:gates`（类似 [tools/maintenance/probe-gates.ts](../../../tools/maintenance/probe-gates.ts)），人工注入一条 `.catch(() => {})` 或非 `isError` `{ status: 'error' }` 必须立即转红。

### S1-02 · `@deepseek-ai/dsh-llm-replay` Cut-Point 切片重放 +“三臂证伪（`FAIL→PASS→FAIL`）”资产 `[A]`
- **来源依据与分母**：`RE-21/05` 验证 Chronicle `$0` Cut-Point 重放能以接近零执行成本击杀 **62%** 的行为级变异体（对比传统全手写 mock `0/192`）；`RE-31/05` 提出回归防“假修”的三臂证明（旧代码复现失败 `FAIL` → 新代码通过 `PASS` → 等价洗消或反例切回仍精确失败 `FAIL`）；`RE-12 Gate 06` 强调 0 轮恢复与成对同轮 diff。
- **命中我方漏因**：打破当前“单测靠手写 stub 失真 + 真模型 Eval 太慢不敢频繁跑”的断层（漏因 6），并直接对接 [docs/testing.md](../../../docs/testing.md) 五级测试阶梯的第 4–5 级。
- **DSH-First 落地方案**：根 [package.json](../../../package.json) 已安装 `@deepseek-ai/dsh-llm-replay` 与 `@deepseek-ai/dsh-agent-loop-testkit`。把关键故障录制成小型 `ReplayOverrideDoc` 切片（配合原生 `childFiles` 与 `assertConsumed()`），成为高频缺陷的零成本行为回归；关键修复（尤其是跨协调器/工具调用顺序类 bug）强制在修补节点用三臂检查确认不是“改宽松断言过的测试”。
- **边界**：禁止把大体积无裁剪会话整包提交入库，每条切片仅保留断口前后最小回合，并受 `assertConsumed()` 看守防静默跳过回合。

### S1-03 · Compaction 压缩悬崖专测 & Eval 解禁压缩真实通道 `[A + B]`
- **来源依据与分母**：`RE-12 Gate 02` 实测汇总揭示长程对话进入压缩后，软规则遵循呈 **`8.3×` 衰减**、声明式规则下跌 **`38–48pp`**；`ARCBench` 证明即便 **`70.1%` 规则原文仍留在压缩后上下文**，模型违规率仍飙升 **`2.6×`**；`Compact-Bench` 显示 LLM 摘要保持率 `<=16%`（对比机械式 `79.1%`）；`CompAct-Bench` 统计 **`91.6%–97.7%`** 的失败案例伴随压缩后无进展空转。
- **命中我方漏因**：直指 [checks/eval/lib/harness-adapter.ts](../../../checks/eval/lib/harness-adapter.ts) `L362-364` 显式禁用 `compaction-basic` / `command-compact` / `tool-result-pruner` 导致的系统性评测失明（漏因 3）。
- **DSH-First 落地方案**：保留现有 31 条快跑回归默认配置以不破坏既有基线，同时利用原生 `@deepseek-ai/dsh-compaction-basic` 与 `@deepseek-ai/dsh-llm-replay` 开辟独立的**压缩悬崖回归簇**（涵盖 `compaction-basic` 真实触发前后、`brain-hooks` 增量 `sessionMemoryRev` 重注验证、`cabinet-external`/`cabinet-sealed` 规则在压缩后不得松动）。
- **边界**：禁止一刀切修改现有全部 Eval 用例超时阈值或强制全部默认开启压缩导致基线失控对比。

### S1-04 · 协议与工具契约“三腿校验”及 `dsh-tool-testkit` 边界模糊 `[A + B]`
- **来源依据与分母**：`RE-12 Gate 01` 总结 MCP 故障中 **`87.83%`** 属配置/协议边界缺陷（并且 MCP SDK 会把 `validateToolOutput` 错误包装成 HTTP-200 `{ isError: true }`）；`RE-12 Gate 07` 定义工件静态 Linter（`additionalProperties: false`、hint 互斥、`Jaccard > 0.80` 工具描述重叠、`<=150w` 元信息/`<=500L` 正文、禁绝对路径与凭证）；`RE-31/02` 揭示 `ParseGap` 与 `Tool-Call Smuggling`（**`43/55`** 来自两端 JSON 解析语义不一致）；`RE-31/07` `ToFu` 在不崩溃下检出 **253 个** MCP 运行时漏洞。
- **命中我方漏因**：正中 `BUG-653` / `BUG-655` / `BUG-663` / `BUG-664` 等近期围栏漏洞群（[261214 围栏泄露复盘](../../_archive/settled_issues/261214-fence-leak-postmortem-and-adversarial-test-assets.md) 与 [adversarial-fence-matrix.md](../../methods/adversarial-fence-matrix.md)）。
- **DSH-First 落地方案**：① 评估接入 `vendor/dsh/packages/test-support/tool-testkit` 到根 `devDependencies` 作为全工具参数模糊测底壳；② 在纯 Vitest（`tests/core/` / `tests/host/`）系统化引入参数键大小写/别名变体（`path`/`file_path`/`target_path` 等）、冗余未知字段、非对称边界符号以及 HTTP-200 错误包三腿测试（Schema 检查 + 运行时校验 + 模型视角响应解析）；③ 仅以只读参考方式学习 `vendor/dsh/scripts/verify-skill-invocation-metadata.ts` 检查本仓 `SKILL.md` 与工具重叠度。

### S1-05 · 双轨 Property-Based Testing（`fast-check`）+ 离线会话 trace FO-LTL（`AgentLTL`）不变量 `[C]`
- **来源依据与分母**：`RE-31/03` 实证显示 Dual-Track PBT 能发现单测遗漏的 **约 `60%`** 独占缺陷（其中 **61%** 集中在规格状态机与生命周期不变量），但原始生成带来 **`70%–87%`** 误报，必须在独立 **Nightly 池** 运行、采用只读/确定性 seed 锁定（防空壳 PBT 7 种反模式），并对人工分诊设置每日条目上限；`RE-41/01` 展示用轻量一阶线性时序逻辑（`AgentLTL`）直接在真实执行 trace 上断言“未获授权前绝不写 / 中断后绝不再 settle”。
- **命中我方漏因**：直击状态机顺序倒置（漏因 5）与多专席并发/取消竟态（漏因 2），避免靠人工穷举组合顺序。
- **DSH-First 落地方案**：直接解析 `@deepseek-ai/dsh-session-persistence-jsonl` / `@deepseek-ai/dsh-session-snapshot` 与 `dispatches.json` / `matters.json` 状态快照生成回放日志，先对 `src/core/ifc/`（路径、污点单调性）和派单/例程状态迁移写少量**确定性 seed** `fast-check` 测试进日常单测，其余高探索性生成 + trace 时序扫描严格放入 Nightly 池（默认**不阻断 PR**）。

### S1-06 · 增量变异探针（`stryker-js --incremental`）+ 副作用精确写计数断言 `[B / C]`
- **来源依据与分母**：`RE-31/07` 给出震撼对比：**LLM Judge 对副作用（Side Effects）错误的召回率仅 `24.1%`**，必须依赖**精确写计数（Exact Write-Count）与工作区 Diff 检查**；`RE-31/01` 主张只在变更切片上运行 `stryker-js --incremental` 检验断言强度（并遵循 `ClassEval` `baseline_test_exec_rate == 1.0` 前置门槛）；`RE-51/01` 指出模型生成测试 `Req2Test` 杀变体完备率仅 **`33.8%`**，不能替代断言硬度检验。
- **命中我方漏因**：补强现有 [notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 划出的红线——**我们拒绝把“全仓覆盖率/变异分 KPI”放进 PR 阻断门，但高度需要用增量变异探测 `src/core/safety/` 与 `src/core/ifc/` 测试是否成了只过行数的空壳**。
- **DSH-First 落地方案**：`tests/host/` 与 `checks/eval/` 直接复用 `@deepseek-ai/dsh-session-snapshot` 的 `captureExpectedWorkspaceSnapshot` 与 `stabilizeRefreshLog`，把副作用验证从文本匹配升级为**文件/事件计数精确比对**；`stryker-js --incremental` 仅作为局部模块离线自检或 Nightly 参考探针。

### S1-07 · Eval 运行器精密化：`temp+seed`、Rubric 预检与 `NOT TESTED` 独立分母 `[B]`
- **来源依据与分母**：`RE-11` Gate 04b 发现即使锁 `temp=0`，在缺少显式 `seed` 时仍有 **`2/7`** 样本不可复现；`RE-11` 对评分标尺做预检发现否定/条件分支易致错判（`OR 5.6`），且从 Judge prompt 移除参考答案会让分组内一致性 ICC 从 **`0.88` 跌至 `0.628`**；`Centroid 10%` 抽样触发阈值要求样本规模足够（`N>100` 且 `>=2` 轮完整运行，明令禁止 `<5pp` 伪微调决策）；`RE-22` 要求 **未测 / 跳过（`NOT TESTED`）样本不得并入通过分母**（同时规避 `_MISSING` 哨兵假填）。
- **命中我方漏因**：直接对接本仓 [checks/eval/run.ts](../../../checks/eval/run.ts) 与 `checks/eval/lib/{config-audit,grader}.ts`，把已具备的三重 SHA、`repeat>=3`、离线 Judge 校准提升到统计学严密水平。
- **DSH-First 落地方案**：在 `checks/eval` 增加：显式传出/记录 `seed`（若底层模型支持）、严格分离 `NOT TESTED / SKIPPED` 与实测分母、禁止跳过校验时静默计入总分、给现有 31 条 YAML 的评分细则补一条纯机械 Rubric 歧义/参考答案缺失 preflight，并标明当前 `N=31` 样本容量下禁拿 `<5pp` 波动充当模型好坏定论。

### S1-08 · Lossy Printer（有损边界还原器）与管道防截断自检 `[A + B]`
- **来源依据与分母**：`RE-51/03` 提出 **Lossy Printer** 设计：验证器不能只看序列化 JSON 结构，必须同时输出/断言两份视图——内存规范 `state` 与经过截断、摘要、合并、Token 上限裁剪后**真正进入模型的 `rendered_text`**；`RE-01` 提醒任何脚本/门禁里出现 `| head` / `| tail` 都可能制造 `SIGPIPE 141` 与 `0 tests` 假绿。
- **命中我方漏因**：直接修补 [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 与 `dispatch-coordinator.ts:502,735-756` 长期存在的“程序内以为注了 / 截了，模型实际看到的上下文早已失真或被撑爆”问题。
- **DSH-First 落地方案**：利用 `@deepseek-ai/dsh-session-log-export` 的 `formatSessionMarkdown` 联合现有的 `pnpm cabinet:preview-prompt`，扩展一个零真模型断言工具：**对给定的超长派单回报、压缩边缘对话、多席位记忆输出做双视图快拍——结构状态 vs 实际入模文本边界（确认 B8 增量、安全红线没在裁剪时被截丢）**。同时在仓库门禁里禁在检查脚本中使用裸 `| head` / `| tail` 吞 exit code。

### S1-09 · PoC-Only 缺陷接诊、SBTM 探索宪章与 Probe → Gate 毕业 SLA `[B]`
- **来源依据与分母**：`RE-01/07` & `RE-31/06` 引用 `RELAY` 基准：**只靠散文描述 bug，模型/修复者改错 bug 的比例高达 `50%`**，改为强制 PoC-Only（附可重放最小复现命令/日志/快照）后准修率从 **`26%` 跃升至 `63%`**，且跨模型修复时**干净新上下文优于同模型多轮累积（`p=0.006`）**；`RE-03/05-06` 给出 SBTM（基于宪章的探索式测试）+ 四层瘦身与坏测试**隔离 SLA**；`RE-02/06` 给出 `git worktree` 隔离红证明与门禁由“提示”渐进“硬化”的垃圾回收速率控制。
- **命中我方漏因**：结合前期 568 缺陷（尤其 0/105 CI 截获的探索发现波）和本仓已有工具 [probes/diagnose/diagnose-core.ts](../../../probes/diagnose/diagnose-core.ts) 与 [AGENTS.md](../../../AGENTS.md) 的缺陷流。
- **DSH-First 落地方案**：在不增加“Note 数量/字数门禁”（遵循既定否决边界）的前提下，优化缺陷验收入口约定：涉及逻辑/运行态的 `BUG-NNN` 在定性为“修复就绪”前优先附一条可脱离上下文重放的最小 CLI / Eval / Replay 复现载体（可用 `diagnose` 采集的脱敏切片 + `@deepseek-ai/dsh-llm-replay` 生成）；并在探索发现进回归池后定期执行 `4-layer slimming` 归并同类冗余用例，防止 `69,880` 行验证面继续线性膨胀。

### S1-10 · 技能与提示“因果剥离瘦身（`Stress-test & Strip`）” + 巨石模块分解规划 `[B / C]`
- **来源依据与分母**：`RE-02/07` 提出对注入模型的指令文件做 **`Stress-test & Strip`（随机或逐段遮罩后重测真实任务，保留唯一因果有效的约束）**；`RE-12 Gate 06` 引用 `SkillTriage` 表明 **`68.8%`** 的工具使用衰退直接出自“看似相关的 `SKILL.md` 本身”，其中 **`62.6%` 源自过度验证（`EV`）引发的冗余步骤与跑偏**；`RE-51/06` 证明把 **17k 行**巨石模块分 15 步拆解为 19 个小模块可使关联任务的输入 token 降幅高达 **`-82.9%`**，同时设置 `1500 LOC` 为单文件预警线。
- **命中我方漏因**：直接响应 `probes/diagnose/diagnose-core.ts`（`1,890` 行）和 `dispatch-coordinator.ts`（`>1,600` 行）两个巨石热点，以及多席位 `presets/` + `SKILL.md` 日益变厚的维护与上下文成本。
- **DSH-First 落地方案**：先在静态审查中加入“单生产/工具脚本超过 `1,500` 行提示拆分（非硬阻）”软警戒线；后续对席位核心 `SKILL.md` 尝试在 `@deepseek-ai/dsh-llm-replay` 或离线 Track A/B 中做逐段剥离测试，踢掉引发过度验证（`EV`）或零因果收益的套话，保留精准、无冲突的动作短句。

---

## 四、系统 2（运行态桌面幕僚插件 Harness）八大高杠杆加固

> 运行态加固严格执行：**能在 `vendor/dsh` 原生接口（hook / patch / schema）内解决的，绝不重造运行机制；必须补的仅留在 `src/host/` 与 `src/core/` 薄层，严禁越界触碰 `vendor/dsh/`。**

### S2-01 · 解锁 `agent/pre-step` 二环确定性熔断 + 全量激活原生 `timeout-policy` `[A + B]`
- **来源依据与分母**：`RE-21/06` 定义多步代理的 **Ring 2（无 LLM 参与、零幻觉）确定性熔断层**，并与 `RE-21/03` 实证互证：代理真实死循环里**非完全相同参数重试（non-identical arg）占比高达 `12.5%–22.2%`**，而 DSH 默认 [repeat-tool-reminder](../../../vendor/dsh/packages/guard/repeat-tool-reminder/src/index.ts) 追踪的“严格相同参数连续重复”仅占 **`0.8%–1.8%`** 且还仅是软劝阻。
- **DSH 原生可用资产**：[agent.ts](../../../vendor/dsh/packages/core/agent-loop/src/agent.ts) 原生 `agent/pre-step` 允许插件返回 **`{ kind: 'reject' }`** 直接安全叫停当前轮；[timeout-policy](../../../vendor/dsh/packages/guard/timeout-policy/src/index.ts) 已在 `base` 激活，只欠工具声明 `timeoutMs`。
- **加固设计（零改 `vendor/dsh`）**：
  1. 为全部宿主自定义工具（`roster-bridge`、`verify-tool`、知识库/MCP 桥接工具等）按操作性质补齐显式 `timeoutMs`，立刻激活原生 `TOOL_TIMEOUT` 守卫（并用门禁防未来新增工具遗漏）；
  2. 在 [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 的 `agent/pre-step` 与 [ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 接入 Ring 2 状态追踪：统计单回合累计步数、基于“工具名 + 目标资源路径/主机 + 连续失败态”的滑动窗口（捕捉**换参数死循环**），叠加遥测字段缺失/`NaN`/非法类型的 **fail-closed** 兜底与上游异常速率熔断；达阈值直接通过 `agent/pre-step` 原生 `{ kind: 'reject' }` 收口并输出明确中文用户提示（而非让无限 `while(true)` 烧光预算）。

### S2-02 · 订阅原生 `compaction/summary` 并与 `sessionMemoryRev` 联动重注 `[A]`
- **来源依据**：`RE-12 Gate 02` 实证压缩后规则遵守率跌 **`38–48pp`**（哪怕 `70.1%` 文本表面上还在）。
- **源码实证对照**：`cabinet-core.patch.yml` 三档均已启用 `compaction-basic`；`growth-coordinator.ts:224` 已订阅 `compaction/summary`，但 **`brain-hooks.ts` 完全未订阅**，叠加 [service.ts](../../../packages/dsh-smart-assistant/src/host/service.ts) `L1370-1395` 的 `sessionMemoryRev` 机制，导致长会话压缩后 B8 增量规则静默丧失且不再补发。
- **加固设计（零改 `vendor/dsh`）**：在 `brain-hooks.ts` 订阅原生 `compaction/summary` 事件：一旦某会话发生摘要，立刻重设该会话的 `sessionMemoryRev` 重注位并标记关键规则（如安全预设硬红线、未完派单契约）需要在下一 `agent/pre-step` 重新显式锚定。

### S2-03 · 修复悬空异步 `AbortController` 与 `deskDir` 并发写入仲裁 `[A + B]`
- **来源依据**：`RE-21` 揭示多子代理共享可写工作区而无文件租约/中断回执时的状态撕裂；`RE-12 Gate 05` `Oathpost` 指出所有关键边界拦截必须落在统一工具执行入口上（不绕行、大数溢出即 fail-closed）。
- **源码实证对照**：[dispatch-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) `L1053` 丢弃了 `new AbortController()` 引用，导致 `L786-820` `interruptOpenDispatchesForMatter()` 无法真实停下仍在写盘的子代理；同时 `L1050` 所有异步专席共享 `host.deskDir`，且 [ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) `L472` 对 `origin === 'subagent'` 将写预算降级为 `'overflow-allow'`，在原生 `maxActiveSubagents = 8` 上限下形成并发写暗礁。
- **加固设计**：在 `dispatch-coordinator` 内存中持久登记每个活跃子代理的 `AbortController`（并在停用/插件销毁/matter 中断时真调用 `.abort()`）；收敛同一时期并发修改共享 `deskDir` 同一目标文件或开放 `'overflow-allow'` 的权限策略，改为按 dispatch / matter 划分写前缀或在 `ifc-hooks` 对共享文件实施原子串行锁 / 明确拒绝覆盖提醒。

### S2-04 · 有界、结构化派单回报信封（根治 *Orchestrator's Tax* & *Game of Telephone*） `[B]`
- **来源依据**：`RE-21/01,03` 定义 *Orchestrator's Tax*（协调器上下文被多个子代理详尽过程报告撑爆导致遗忘主目标）与 *Game of Telephone*（多层自然语言转述逐步丢失关键约束、数值或异常条件）。
- **源码实证对照**：`dispatch-coordinator.ts:735-756` 在把异步结算结果打回主会话时，UI 预览截断至 240 字（`L502`），**但送入主模型上下文的 `envelope` 却未加预算上限直接内嵌完整 `reply`**，且指令要求主幕僚逐层口语转述。
- **加固设计**：给入主会话 `envelope` 设置硬字节/行数上限 + 强制固定字段结构（`status` / `artifacts` 文件路径列表 / `pending_decisions` / `error_code` / 受限摘录）；完整长报告一律写入可检索文件工件并回传路径指针，同时利用前面 `Lossy Printer` 对信封裁剪端与模型实际接收端做双对拍验证。

### S2-05 · 统一工具“错误通道”与外部 MCP 200 假成功载荷嗅探 `[B]`
- **来源依据与分母**：`RE-21/03` 实证 MCP / 外部工具返回 HTTP-200 内的 `partial_success` 导致模型编造后续动作概率高达 **`38.3%`**，而静默有效信息 `quiet_value` 导致人工/评测漏检出现 **`-32.5pp` 悬崖**及 **`39%` 错误传播链**；`RE-12 Gate 01` 确认原生 `mcp-client` 仅盯 `isError: true`。
- **源码实证对照**：`dispatch-coordinator.ts:492,868-873,1072,1156,1243-1249,1259-1305` 与 `roster-bridge.ts:919-924` 多处出现异常捕获后回 `{ status: 'error' }` / `{ ok: false }` 在非 `isError` 通道上，以及子代理空文本直接回填 `'(completed with no text output)'` 误记 `status: 'done'`。
- **加固设计**：① 严格收口本仓自写宿主工具：所有执行失败、超时或部分中断必须显式返回协议错误标识（`isError: true` 或明确的异常语义，禁返回空字符串装 `done`）；② 在 `ifc-hooks` / `tool-policy-hooks` 对外部 MCP 工具返回的成功对象增加轻量确定性载荷检查：若检测到常见语义标志（如顶层 `ok === false`、`error` 非空、`partial_success`、`truncated: true`）且上游未标 `isError`，自动在回注文本前附加显式告警标签，阻断模型把部分失败脑补为全部完成。

### S2-06 · 协调器“先持久化/意图锁 + 幂等键 + 失败回滚”重构 `[B]`
- **来源依据**：`RE-21/05` 步中崩溃幂等原则（先落盘意图，后投递不可逆侧效应；重试必须带幂等键，禁止盲目删单重建导致双倍执行）。
- **源码实证对照**：
  - `routine-coordinator.ts:203-214` 必须删除 `catch { targetSid = primary.currentSessionId }` **静默回退主席**逻辑，改为明确失败记录 + 不跨席污染；`L147` 查询原生调度失败时禁止当成空列表重建；`L379-383` 补齐对齐 `toggleRoutine` 的 `syncErrors` 回滚；`L472-489` 先写 `running` 状态与幂等运行 ID 再 `followup`；
  - `matter-coordinator.ts:424-445, 864-880` 先持久化再派发，并在初始派发失败时回滚事项；
  - `dispatch-coordinator.ts:985-989` 区分可安全重试与已投递超时，严禁无状态盲重建；
  - `seat-lifecycle.ts:151-191, 424-430` 除特定业务可预见错误外禁吞归档异常，CAS 失败时必须回收新创建的孤儿原生会话；
  - `growth-coordinator.ts:509-521, 689-748` 禁止跨事件坐标盲降级与先拷贝文件后写元数据。

### S2-07 · 运行态 RV 物理拦截单通道延续（Parse-Once + 白名单投影） `[D + B]`
- **来源依据**：`RE-12 Gate 05` `AgenticRV` 明确要求运行时观测与计分必须区分“模型尝试调用但被拦截”和“真实变更已经落地”；`RE-31/02` 指出跨层重复解析是 `43/55` 工具走私漏洞元凶，必须坚持**入口单次解析 + 白名单字段投影向内传递**；`RE-51/05` 验证纯靠规则提示词约束（没有物理拦阻）在对抗下有效性仍跌落 **`98.2% → 90.9%`**。
- **DSH-First 对齐**：延续本仓 `src/core/ifc/`（[paths.ts](../../../packages/dsh-smart-assistant/src/core/ifc/paths.ts)、[ssrf.ts](../../../packages/dsh-smart-assistant/src/core/ifc/ssrf.ts)、[taint.ts](../../../packages/dsh-smart-assistant/src/core/ifc/taint.ts)）+ [ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 物理三档架构；后续凡补强 `MCP` 动词与参数边界（如 `BUG-655`/`BUG-663`），继续守住**单次规范化解析 + 白名单键名投影**，不把硬隔离交回给 `SKILL.md` / `SOUL.md` 文本自觉。

### S2-08 · “默认即安全（Dan Luu Default）”席位模板与运行态诊断单链对齐 `[A + B]`
- **来源依据**：`RE-51/04`（`Dan Luu Default`）证明系统的安全下限取决于开箱默认配置而非用户/Agent 记住手册里的哪一条；`RE-12 Gate 06` 说明越少、越精确、不相互打架的 `SKILL.state` 约束才不易触发 `62.6%` 过度验证漂移。
- **DSH-First 落地方案**：检查默认模板 [packs/executive-cabinet/](../../../packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml) 与三档 `patches/` 默认参数，让默认即具备合理超时、非无限重试（审计 `llmRetry.mode !== 'always'`）、清晰的只读知识库/可写工作台边界；同时让 [probes/diagnose/diagnose-core.ts](../../../probes/diagnose/diagnose-core.ts) 能直接导出上述 Ring 2 熔断事件、协调器拒绝理由与压缩前后快照标签，方便真机事故一眼归因。

---

## 五、明确不借鉴 / 暂缓边界清单（9 项克制）

| 序号 | 知识库中的方法 / 思路 | 裁决与具体原因（对照本仓现状与 ADR） |
|---|---|---|
| **1** | **重型外部 Eval / Benchmark 平台**（DeepEval / Ragas / Promptfoo 等） | `[E · 不借]` 违反 [2026-11-29 否决记录](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 与轻量四支柱纪律，且本仓 [checks/eval/run.ts](../../../checks/eval/run.ts) 已自洽实现三重 SHA、Minefield DAG 与离线校准。 |
| **2** | **PR 阻断级代码覆盖率数字门槛或全量 VLM 视觉打分** | `[E · 不借]` 易引发无效占位测试与“覆盖率幻觉”（`RE-31/01` 亦证实），明确拒绝接入 PR 卡口；保留现有 `12` 条 CDP 冻结旅程 + `walk:dirty`。 |
| **3** | **把高误报动态探测直接挂成 PR 阻断红线**（原始 `fast-check` 70–87% FP、`IAL-Scan` 80% FP） | `[E · 禁直入PR]` 按 `RE-31/03`、`RE-21/04` 实证，未分诊先拦截会立刻催生绕过与基线腐化；只允许在 Nightly 池或 `WARN` 试用收口后再升格。 |
| **4** | **Eval 中使用多轮 `Direct-Refine` 自动优化 Judge 标尺或在线 LLM 重算护栏** | `[E · 不借]` `RE-31/07` `Mubric` 显示 `Direct-Refine` 反而使准确率从 `47.94% → 45.38%`；保持人工校准基线 `checks/eval/calibration/baseline.json` 与纯 Ring 2 无模型确定性熔断。 |
| **5** | **C / Rust 形式化模型检测引擎（CBMC / Kani / 跨源码符号执行）** | `[E · 不借]` 技术栈与 DSH TypeScript/Cordis 插件生态不匹配（`RE-41/02` 亦建议仅吸取其“分阶段目标致盲”回归验证思路而非强套工具）。 |
| **6** | **新增仓根目录或再拆新顶级 Test Lane** | `[E · 不借]` 触犯 [checks/gates/commit-safety.ts](../../../checks/gates/commit-safety.ts) Gate 11 仓根目录闭集守卫及 [2026-12-09 否决分拆 lane 记录](../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md)。 |
| **7** | **新增“文档字数 / Note 数量”类形式主义门禁** | `[E · 不借]` 违反 [2026-11-30 否决记录](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)；保持因果有效性检查而不靠凑字数卡人。 |
| **8** | **用 `SKILL.md` / `SOUL.md` 等提示词软约束替代 `ifc-hooks` 物理围栏** | `[E · 不借]` `RE-51/05` 实证单纯文本防火墙在对抗下必退化（`98.2% → 90.9%`），安全与路径边界永远以运行态物理拦截为准。 |
| **9** | **改写 `vendor/dsh/` 源码来绕行问题** | `[E · 最高禁区]` `vendor/dsh/` 为只读外部权威（[AGENTS.md](../../../AGENTS.md) 规则 1）；一切调整只允许通过本仓适配器、`patches/` 或按正式升级程序走 `pnpm sync-dsh`（需人类明确授权）。 |

---

## 六、分阶段实施优先级建议（仅作研究输入，待审定后按需拆卡）

| 批次 | 聚焦组合（横跨 S1 + S2） | 核心预期收益 |
|---|---|---|
| **P0 · 零依赖止血与原生接线** | `S2-02`（`brain-hooks` 订阅 `compaction/summary`）+ `S2-03`（真持 `AbortController`）+ `S2-06`（消除回退主席与 `.catch(() => {})`）+ `S2-01`（全宿主工具补 `timeoutMs` 激活原生 `timeout-policy` + `pre-step` 步数/无进展截断）+ `S1-03`（`checks/eval` 增加开启压缩的专项回归，不破坏快基准） | 不新增任何包，直接封住最危险的静默串席、失控死循环、幽灵子代理写盘与长对话压缩失明。 |
| **P1 · 资产沉淀与结构门禁硬化** | `S1-01`（吞错/非 `isError` 静态检查先 `WARN` 试用）+ `S1-02`（`@deepseek-ai/dsh-llm-replay` Cut-Point 行为切片库 + 三臂验证约定）+ `S1-04`（引入 `dsh-tool-testkit` 跑全工具参数键与 HTTP-200 载荷模糊测）+ `S2-04/05`（有界回报信封与错误通道归一）+ `S1-07/08`（Eval `NOT TESTED` 分母/Rubric 预检与 Lossy Printer） | 把 568 历史漏虫高频区（吞错、MCP 参数缝、异步回报失真、空完成）转化为可持续执行的回归护栏。 |
| **P2 · 夜间高阶防线与代码去肥** | `S1-05`（Nightly 池 `fast-check` + trace `AgentLTL` 时序扫描，严格设置误报分诊上限）+ `S1-06`（局部关键核 `stryker --incremental` 断言体检）+ `S1-10`（1,500+ 行巨石文件渐进拆分与 `SKILL.md` 因果剥离瘦身） | 建立长期自动巡检与架构熵减机制，控制 `69,880` 行验证面维护成本不继续膨胀。 |
