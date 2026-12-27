---
topic: 双路独立上下文红蓝对抗、事前验尸与 K1–K6 最终裁决
intent: 忠实记录独立红队 A（代码/门禁/DSH 契约）与红队 B（运行态智能体/评测统计学/控制论）对蓝方初稿的源码级证伪，呈现事实勘误、事前验尸场景与重构后的 EVOI 三轨实证方案
---

# 双路独立上下文红蓝对抗、事前验尸与最终裁决

> 性质：研究原料（只读推敲与对抗记录，零生产源码改动）。
> 对抗架构：在零作者辩护上下文条件下，派发两支职责正交的只读 `research` subagent 分别按“有罪推定”直查仓内一手源码与统计学边界，并由主维护视角对全部关键源码引文二次抽核确认。
> **认识论披露**：本轮红队 A/B 均属于同家族大模型静态+只读探针证伪（L0 滤网），其价值在于**用真源码和数理推导高效消灭坏方案与假前提**；对于需要真实运行分布回答的经验问题，仍严禁拿本报告当“正收益已证”门票。

---

## 一、红队打穿的 9 项一手事实勘误（原样记账，不遮掩）

以下均为独立红队直查仓内源码后抓出的蓝方初稿错误，现逐条修正为基准事实：

| # | 原材料位置 | 蓝方初稿陈述 | 仓内一手源码真源（经二次抽核） | 影响的主张 |
|---|---|---|---|---|
| 1 | 材料 1 §2.2 | `src/` 含 639 行 `BUG-NNN` 注释（447 `//` + 192 `*`） | 漏扫 106 行 `/*`/`/**` 单行块注与 1 行尾注，实际共 **746 行**（少算 14.3%） | K1 |
| 2 | 材料 1 §2.2 | `fixed_bugs/` 归档满 30 天出树导致旧号不可直查 | `_backlog/_archive/AGENTS.md:21-23`：30 天仅管 `research/`；`fixed_bugs/` 按号留最新 **60 张**（当前 `maxPrunedBugId=605`，249 行已入 L2），且 `pnpm backlog:history <BUG-NNN>` 对 L2 **O(1) 精确还原** | K1 |
| 3 | 材料 1 §2.2 | `cards.tsx:443-453`、`lifecycle.ts:26`、`scaffold.ts:101` 属“无运行态契约的纯历史壳子” | `cards.tsx:443-453,507-508` 实为极易改坏的 **M9 双步部分失败契约**（`closeMatter` 已落盘而 `archiveSession` 失败时须既返 `false` 又保 `Undo`）；后两者亦包含清晰单源/双源查找契约 | K1 |
| 4 | 材料 1 §2.3 | `exportJsdocProblems` 守护 4,661 行 JSDoc，并列举 5 个示例 | `checks/gates/resolution.ts:227-243,740-776` 仅查 `src/index.ts` 与 `src/roster.ts` 公开导出（**11 文件 / 769 行，仅占 16.5%**）；83.5% 内部 JSDoc 不受 Gate 6 强制，且原举 5 例 **0/5** 在受检面；`fs.ts:298` 与 `memo-gate.ts:34` 亦非复述签名 | K2 |
| 5 | 材料 3 §3.1 | `decision-routing/SKILL.md` 与 `DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE` 属“双源重复”；`SOUL.md` 与 Tier Persona 可“去重单源” | `snapshot.ts:143` 在 `role === 'matter'` 时不注入冻结头 triage，`SKILL.md:77-102` 独占 `wait: false`/`asNew: true`/`superseded`/`(recommended)`；`packs/` 可被用户替换或省略 `SOUL.md`（`pack.ts:952-953` 仅 warn），且 Headless/`ephemeral`（`snapshot.ts:109`）全程无 `SOUL.md`，Tier Persona 必须 100% 自闭 | K4 |
| 6 | 推敲卡 K4 & 材料 2 §3 | 用 `checks/eval`（`replay + live`、`repeat >= 3`、`minPassPowerK=1`、`--baseline`）做删文消融 | ① `--mode replay`（`harness-adapter.ts:388-438,665-715`）不调 LLM，全删提示词照样 37/37 全绿；② `engine: sdk` 禁 `cabinet-roster`（`harness-adapter.ts:346`），导致 6 条 `finance`/`research` 用例在 live 下跌落 `ephemeral` 根本不读 `SOUL.md`；③ `stats.ts:606-637` 是严格**优效门**，100% vs 100% 必判 `CEILING_SATURATED → ok: false` 死锁非劣效消融；④ `EVAL_PROMPT_WATCH_PATHS` 漏看 `patches/`；⑤ 单题 `repeat=3` 对 80% 退化有 **51.2% 假绿率**，37×3 联合 `minPassPowerK=1` 对 99% 真实准确率有 **67.2% 假红率** | K4 / K5 |
| 7 | 材料 2 §3 L5 | 本仓已规定异家族离线校准且可将新治理撤退条件写入 `_backlog/triggers.md` | `checks/eval/lib/config-audit.ts:183-188` 硬拒 `judge.enabled=true`（无接线 Judge runner，只有 `--judge-calibration` 离线算分器与 `--export-blind-pairs` 导出器）；`_backlog/triggers.md:6-13` 有极窄准入红线，禁止塞入无自然触发观测点的小机制 | K5 |
| 8 | 推敲卡 K6 | “在 R8 审计窗口尚未完成前禁止新增基础设施” | `_backlog/bugs/README.md:11,26`：R8（`BUG-1014..1084`，71 卡）早已归档，当前已分配至 **BUG-1120**（107 张新卡，`source: e2e` 已抓 `BUG-1088/1098/1099/1118` 等 4 张真实产品缺陷）；kill criterion 实为 **R8–R10 连续三轮完成后**，且 `mistake-classes.md:31` 账本与 12-23 Note 自身已漂移 | K6 |
| 9 | 材料 3 §2.2 & §3.1 | Gate 08 行长“1,500–2,000 字”；外联 Tool honesty 在 `cabinet-core.patch.yml:154` | 实测 Gate 02 确为 1,850 字符，Gate 08 为 1,092 字符；外联 Tool honesty 在 **L153**（L154 为 L0 禁空交付目录） | K3 / K4 |

---

## 二、4 个最致命的事前验尸场景（Pre-mortem）

1. **安全重构失明 + 审查软目标替代（击穿 K1 + K2）**：按 K1 剥掉 `guard.ts` / `service.ts` / `cards.tsx` 中的 `(BUG-NNN)`，而本仓 `git blame` 多处已被重构与 101-bug 合批提交覆写；后续 Fresh Agent 失去调用 `pnpm backlog:history` 还原 L2 原卡攻击载荷的唯一 O(1) 主键，误“简化”安全白名单或部分失败逻辑。随后进入加入 K2 注释检视的 `commit-adversarial-review`，评审 subagent 随手挑 2 处注释措辞即合法填出 `Adversarial-Review: Decision Changed`，绕过 `commit-evidence.ts:171` 却挤占了 P0/P1 安全证伪预算。
2. **三层假绿消融致运行态失防（击穿 K4）**：对 Tier Persona 与 `decision-routing/SKILL.md` 做“去重”后，先过盲聋的 `--mode replay`，再在 `patches/` 未被 pin 监控、`decision-routing` 0 用例、`engine: sdk` 跳过 `SOUL.md`、且 `repeat=3` 具备 51.2% 单题假绿的现状下跑 `--mode live` 看似无恙；用户切自定义 `activePack`、省略 `SOUL.md` 或跑 Headless / `matter` 会话后，外联席开始虚构日程承诺、封密席乱建空目录或遗漏 `superseded` 协议。
3. **隐藏 L2 盲区爆破 + 跨仓章节锚点漂移（约束 K3）**：将根 `AGENTS.md` #2/#9/#10 过度压短并一并砍瘦 `docs/testing.md` / `docs/policy.md` 后：① 因为静态门禁拦不住 Agent 做视觉验收错跑 `pnpm start`，导致用户 `runtime/harness-home` 被污染；② 误删 `waitForAppInteractive()`（防 `#root inert`）或 `normalizeSessionSnapshot` vs `normalizeSessionSnapshots`（防剥 `version`）等防雷细则导致旧坑复发；③ 破坏 Gate 16f（8 篇 Note 唯一活 owner）、Gate 16g（`notes/rejected/` + `.rgignore` 字面）或 `lanes.ts`/`commit-evidence.ts` 硬编码的 `#1–#14` 与 `§五.2/§五.3/§七/§八` 引用。
4. **6 级统一门票 + 优效门死锁引发分析瘫痪（击穿 K5 + K6）**：把可 1 commit 回滚的 Type 2 文档去重绑上 18–30 次 Coding Agent 会话消融（烧 1.5M–4.5M tokens，1,000–2,000 次冷启动才回本）直接杀死一切正当减法；同时 K5 新造的一堆 L5 散文流程与 K6“零新增基建”正面自相矛盾，把“反官僚推敲”变成新一层无牙官僚。

---

## 三、K1–K6 最终裁决表

| 编号 | 裁决 | 幸存的硬内核与收窄边界 |
|---|---|---|
| **K1** | **部分证伪 → 反转重切** | **禁止批量或顺手剥除安全/并发/边界不变量句尾的 `(BUG-NNN)`**——它是本仓 L1/L2 冷库 `pnpm backlog:history` 在 `git blame` 断链后的唯一 O(1) 外键。真正值得清理的仅是：① 无索引价值的 `Round-N` 前缀（全 `src/` 仅 27 行）；② 确实失真/死代码注释与纯复述代码的旁白。且仍**严禁新增第 18 道正则门禁**。 |
| **K2** | **现形态彻底证伪 → 撤回** | **绝不把注释/抑制检视塞进 `commit-adversarial-review` 4-Shot 阻断协议**（防稀释安全预算与 `Decision Changed` 软目标替代）；抑制指令已由 L2（`.oxlintrc.json` + Gate 2 + `lanes.ts`）封死无需降级到 L5；Gate 6 `exportJsdocProblems` 实际只管 11 文件 / 769 行公开导出（16.5%），保持不动。 |
| **K3** | **有条件收窄 → 拆案分治** | 必须把**常驻入口（根 `AGENTS.md` 14.0 KB）**与**按需宪法（`docs/testing.md` 43.4 KB / `docs/policy.md` 16.7 KB）**拆开处理：优先级最高、风险最低的是**根 `AGENTS.md` 文件内重复项消重**；必须硬守三不破（Gate 16f 8 篇唯一活 owner、Gate 16g 字面、代码硬编码 `#1..#14` 与 `§` 节号），且对存在 L2 盲区的红线（#2 双 home、#9 视觉验收走 `pnpm e2e:ui` 不碰 `pnpm start`、#10 仓根闭集）保留显式前馈警示；`docs/testing.md` 只清日期复盘叙事壳与三处重复文件名清单，绝不删具体技术防雷细则。 |
| **K4** | **靶标与工具双证伪 → 平面 B 暂不动** | 撤销对 `SOUL.md ↔ Tier Persona` 与 `decision-routing ↔ snapshot-defaults.ts` 的“去重候选”定性（实证为架构隔离与两级渐进披露，非冗余）。**在修好 `checks/eval/` 尺子之前，禁止以“减负/去重”为由删减任何运行态 Prompt/Skill**。本轮对抗额外挖出的 `checks/eval/` 真实尺子缺陷（`engine: sdk` 6 条专席用例跳过 `SOUL.md`、`EVAL_PROMPT_WATCH_PATHS` 漏 `patches/`、优效门死锁非劣效消融）可独立评估是否建缺陷/改进议题。 |
| **K5** | **元诊断已证，6 级统一表证伪 → 重构为 EVOI 三轨制** | **红蓝对抗确实只能作 L0 逻辑证伪滤网（本轮已亲证其高效排雷价值，但绝不等于正收益证明）**。废除大一统 6 级官僚门票，改按 **可逆性 × 因果轨道 × 证据成本比（EVOI）** 分流为下方 3 条正交轨道，兼顾严谨与不瘫痪。 |
| **K6** | **前提过时 → 修正口径并按轨解耦** | 更正时间线为“R8 已结、当前至 BUG-1120，到期点为 R8–R10 连续三轮收口”；不再拿 Plane A 的 R8–R10 窗口绑架 Plane C 纯减法；将“零新增基建”收窄为**非 L1 架构收口类治理改动保持总治理维护面净增量 ≤ 0**（封堵往 Skill/Note 换壳增生），同时显式豁免 L1 架构去债（如收敛 36 处重复 `fail-open-ok`）与修复 `checks/eval/` 尺子缺陷。 |

---

## 四、修正后的“先证有效再动手”方法论：EVOI 三轨证明体系（取代 6 级统一表）

用户追问的核心问题是：**除了红蓝对抗，到底靠什么在动手前真正证明改动有效，又不至于陷入永远动不了手的官僚瘫痪？** 经红蓝对抗收束后的答案是按改动性质匹配 **3 条正交轨道**（红蓝对抗 + 事前验尸固定作为第 0 步廉价排雷滤网）：

| 证明轨道 | 适用改动面 | 为什么绝不用别的办法 | 最低合格“动手门票”（硬标准） |
|---|---|---|---|
| **轨道 A：语义守恒纯减法** | 低风险、1 commit 可 `git revert` 的结构减法（如根 `AGENTS.md` 内部重复项消重、`docs/testing.md` 剥日期叙事壳、同步修清 `mistake-classes.md:31` 既有账本漂移） | 不上 18–30 次 Coding Agent 消融（烧数百万 token、CI 宽 `±15.8pp`，明显成本倒挂） | ① 逐条**语义守恒对账表**（每删一段标出唯一留存 `file:line` 或 Gate 报错文本，证明零丢现行约束与 L2 盲区前馈红线）；② 机械硬校验全绿（`pnpm verify` + `pnpm test:checks` + `pnpm rule:enforcement`，保 Gate 16f/16g 与节号零断）；③ 单次原子 commit，治理维护面净字节严格下降 |
| **轨道 B：真实历史 Diff 盲标回测** | 任何拟新增的研发审查启发式（如独立、非阻断的 diff 级坏注释扫描，绝不混入 `commit-adversarial-review`） | 废除“作者自造 5 坏 + 5 好”合成变异集（$n=5$ 置信区间 `[47.8%, 100%]` 且同分布过拟合） | ① 从本仓真实 `git log` 随机抽 **20–30 个历史生产 commit diff**，由人类事先盲标“真坏注释”与“必须保留的负空间/外部怪癖注释”；② 将候选规则跑在该冻结历史集上；③ 达到 **0 误杀高价值不变量 + 真坏注释精确率 ≥ 80%**（并在含真实安全漏洞的对照 diff 上证实不稀释安全审查）才准试点，否则直接否决进 `notes/rejected/` |
| **轨道 C：修尺后的定向高重复非劣效消融** | 运行态概率性内容面改动（`personas/`、`patches/`、`packs/*/SOUL.md`、`presets/assistant/skills/`、`snapshot-defaults.ts`） | `--mode replay` 不调 LLM 是 100% 假绿；全套 37×3 + `minPassPowerK=1` 同时高假绿（51.2%）与高假红（67.2%）；现有 `stats.ts` 优效门数学死锁删文非劣效 | **先修尺子**（`engine: cabinet-host` 绑定真实 seat 使 `SOUL.md` 生效、`patches/` 进 watch paths、`stats.ts` 补 `non-inferiority` 模式、补齐目标面用例），**再跑定向消融**：仅选 **4–6 条靶标题 + 2 条不相关负控**，单题提至 **`repeat = 10–15`**（80% 退化单题假绿率从 51.2% 骤降至 3.5%，总调用 90–120 次反而比全套更便宜），要求核心红线条件负翻转 = 0、雷区命中 = 0，主观维度复用现成 `--export-blind-pairs` 交人类或离线异家族盲审 |

---

## 五、残余盲区（诚实边界）

1. **学术外部文献**：材料 1/2 引用的 2026 年 arXiv 论文（*Comment Traps*、*Restricted and Outdated Information*、*Evaluating AGENTS.md*）基于网络检索摘要整理，未逐篇下载 PDF 复核原始实验设定与超参细节，**不作为本仓决策的唯一依据**；本仓所有最终判断均锚定在本仓一手源码与机械约束上。
2. **经验性正收益尚未实测**：本轮对抗用静态源码和数理统计高效否决了多个危险方案（K1 剥号、K2 混入高危复核、K4 误删双层隔离提示词、K5 统一 6 级瘫痪表），但对“根 `AGENTS.md` 去重压缩后，Fresh Coding Agent 真实会话的 token 与步骤变化”和“双语重叠 `SOUL.md` 在 `deepseek-flash` 上究竟是双强调增益还是轻微稀释”，均属于尚未实测的经验假设（`Unproven`）。
3. **同家族模型视角**：本轮蓝方与红队 A/B 均在同家族模型下完成，虽然强制隔离上下文并拿仓内源码当客观裁判抓出了 9 项一手事实错误，但仍存在共享审美与系统性视角盲区；最终是否采纳任何候选微切片，须由人类维护者拍板定夺。
