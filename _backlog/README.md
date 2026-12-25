# _backlog · 把问题想清楚

这里用卡片记录尚未确定的问题，收集依据，形成结论，再交接或关闭。做什么由用户本轮请求决定；没有点名，不从卡片清单里自行开工。落进这个区域的 agent 先读门牌 [`AGENTS.md`](AGENTS.md)——流程与状态机在那边；关闭条件、生命周期与目录约定的唯一家是本文件与各子 README。

**backlog 和 notes 不是一条管道，是两个下游。** backlog 把问题想清楚，再把结论路由到 work 或 memory：work 走 proposed/收口卡（切片台账、验收证据、开放 work 在 `_backlog`），memory 走 note 或 trigger。[notes](../notes/README.md) 只接收 memory 那一半；不是每张 issue 都会成为 note。work 由另立收口卡承载时，本卡记下去向即可按关闭条件结束，不等待实施完成；本卡自己转收口卡时，`待落地` 到交付。凡选择了 memory 去向载体（`implemented` / `proposed` / `rejected` note 或 trigger 行），均须与卡归档在同一次改动里落盘（见[关闭条件](#关闭条件)与 [`notes/AGENTS.md`](../notes/AGENTS.md)）。

**收口是完成的一部分。** 触发与完成判据见 [`_backlog/AGENTS.md`](AGENTS.md#收口即归档)。**issue 不是 note**：issue 负责把事做出来并留下证据，note 只接代码、测试与现行文档都解释不了的持久决策理由；准入与收件分别照 [`notes/README.md`](../notes/README.md) 与 [`notes/AGENTS.md`](../notes/AGENTS.md)，路由见 [`issue-to-note`](methods/issue-to-note.md)，默认 `none`。

## 入场票

**两轨共用一张入场票**：问题清楚（什么情况引出、期望什么结果、怎么算完成）+ 验收手段（决定做的事项按 [验收设计](methods/validation-design.md) 写 `## 验收标准`；缺陷卡在翻到修复就绪前写 `## 修好定义`）。票由格式承载，不由记忆承载——缺了哪半张，卡就还不算立起来。

五道门、状态机、翻转守卫、审查记录与 `去向` = [AGENTS.md](AGENTS.md)；本文件拥有入场票、关闭条件、生命周期与目录约定，收口触发与出口守卫归 [AGENTS 的收口即归档](AGENTS.md#收口即归档)。推敲步骤按需查 [方法导航](methods/README.md)，路由结论见 [路由结论](methods/issue-to-note.md)。

卡上的状态、方案或建议都不授予实施权限。已由用户授权的工作按授权范围继续，不重复请求批准。**例外（2026-10-12 拍板，带范围）**：修复就绪的缺陷卡自带修复授权——除非该缺陷是 P0，或其修复触及 [缺陷卡规则](bugs/README.md)「修复通道与授权」的例外面，那些翻 `等人拍板` 走本人，或并进问题卡。例外面清单与严重级的消费方都只有一份正文，在那个文件里，此处不重列。

## 调研先行

需要预研、调研、实验才能想清楚的工作，默认先开 [`research/`](research/README.md) 研究题，不先开一张承诺落地的 issue。开题就给研究题一个活消费者——通常是尚在 `推敲中` 的问题卡，或 trigger、方向判据；没有活消费者的 research 不能留在活跃区（Gate 15）。吃透后在题名页 `> 产出的卡：` 显性 promote 成 issue：把那张推敲卡送入 `待落地`，或新开一张落地 issue 并改记历史消费者；结论不是「做」就按[关闭条件](#关闭条件)落 bug、note、rejected、none。不要越过还缺的调研直接写实现。

## 缺陷怎么走

一条道（翻转表与守卫在 [缺陷卡规则](bugs/README.md)）：建卡即决定这次不修 → **排查**（「根因（假设）」到确认要有证据——一个 bundle、一段 git 历史、一次对照；被证伪的假设留在卡上，不擦）→ **修复就绪**（根因有证据确认 + 修复路径已选 + `## 修好定义` 已写；这一翻同时是车票和授权）→ **修复落地**（`## 修好定义` 满足、证据与 `审查：` 已记）→ 已修归档。查明但决定不修/延后的进待修池；本人叫停同池。`## 修好定义` 可点名验证随哪件工作走（riding 依赖），不写即兴句子。

## 现在要找什么

| 要做什么 | 入口 |
|---|---|
| 看一张卡的下一步 | [五道门与状态机](AGENTS.md) |
| 看还有哪些问题没结束 | [问题清单](issues/README.md) |
| 记录这次不修的缺陷 | [缺陷清单与模板](bugs/README.md) |
| 查同类缺陷的第几次出现与熔断、或某条规则由哪层强制 | [对账账本](ledgers/README.md) |
| 查事实或阅读依据 | 从卡片链接进入 [调研](research/README.md) |
| 澄清需求、比较方案或准备验收 | [方法导航](methods/README.md) |
| 查看工作中遇到什么条件需要重新讨论 | [触发条件索引](triggers.md) |
| 查已经结束的讨论（在盘热窗） | [归档入口](_archive/README.md)，按需要打开 |
| 查已出树冷归档 / 跑归档代谢 | [`_archive/AGENTS.md`](_archive/AGENTS.md)（`pnpm backlog:history` / `pnpm backlog:gc`） |

## 关闭条件

问题已有明确结论，所需确认已得到，需要的去向（work 或 memory）已记录，才可以关闭；已有结论足以回答的，留下引用即可。不是每个问题都要实施，也不是每个问题都要成为 note。按结论检查：

| 结论 | 关闭前留下什么 |
|---|---|
| 做 | `待落地`：`毕业：做现在` + 非空 `## 验收标准` + `去向`；问题、方案、范围、真实比较过的选择及理由；work 去向（proposed/收口卡）已记录；审查/跳过已记；note 只在 [`notes/README.md`](../notes/README.md) § 何时写一条 note 要求时写（若同时实证证伪一条高复犯跨域路径，可伴生或更新 `notes/rejected/`） |
| 以后做 | `去向：deferred`（若已实证证伪其中某条诱人捷径，可伴生 `rejected` 或就地补充所属 owner Note 的 `## Alternatives considered`）；延后的理由、什么时候再看、到时观察什么；trigger/owner 已记录；条件到了新开卡并引用旧卡 |
| 不做 | `去向：rejected`（具备持久防复犯价值时写 `notes/rejected/{class}/` 并挂入所属活 `docs/` 合同页，或就地补充所属 owner Note 的 `## Alternatives considered`）或 `none`；原因、适用范围与重启条件 |
| 结论已经在别处 | `去向：none`，指向已有决定或当前合同，说明它回答了本卡的什么问题 |

**卡与去向载体同变更**：`implemented` note / `proposed` 卡 / `rejected` note（含活 `docs/` 入链与一行原因） / `deferred` 的 trigger 或 owner，与卡归档在同一次改动里落；`proposed` 卡关闭 ≠ 批准。写入时机与对账见 [`notes/AGENTS.md`](../notes/AGENTS.md)。

有了结论的卡用 `git mv` 进 [已关闭问题](_archive/settled_issues/README.md)，文件名和讨论正文保留，frontmatter 的 `status` 改为 `已结`，状态行补结论、审查与去向，修复相对链接并更新两边清单。以后出现新问题，新开卡引用旧卡。

被用户明确叫停、还没有结论的，进 [叫停的问题](_archive/suspended_issues/README.md)，`status` 改为 `叫停`；回到活跃区需要一次明确的新决定。证据或答复尚缺时，留在活跃区并写明下一步。

缺陷按 [缺陷规则](bugs/README.md) 处理：修好进 [已修缺陷](_archive/fixed_bugs/README.md)，查明但未修进 [待修缺陷](_archive/suspended_bugs/README.md)。研究题在最后一个活消费者离开时，整目录随迁到 [调研归档](_archive/research/README.md)。

进入 `_archive/` 后的热窗代谢（L0 留最新热窗与活引用置顶、`suspended_*` 豁免、严禁手删卡或手改 `ledger.json`、超阈值走 `pnpm backlog:gc`）统一由 [`_archive/AGENTS.md`](_archive/AGENTS.md) 规范。

## 卡的生命周期

frontmatter `status` 是当前阶段的唯一家——一个值，只在带守卫的翻转中变；状态行**镜像**它（issues 的引导词、bugs 的 `状态：` 记号、research 题名页的 `> 状态：`）并拥有**历史**——结论追加、出口补结论与去向；目录承载粗位置（活跃区 vs 归档池）。各轨的翻转表（守卫 / 谁 / 记录）分别在 [问题卡规则](issues/README.md)、[缺陷卡规则](bugs/README.md) 与 [调研规则](research/README.md)。

共享翻转法：**沉默不翻转**（等待答复不改变阶段）；**每次翻转是带守卫的动作 + 记录**；**出口值只在归档的那次改动里翻**；「可关闭：是」是出口守卫旗，与搬迁同落。状态行可带「毕业：」倾向字段，头必须是闭集 `未定 | 做现在 | 以后做 | 不做 | 已在别处`——四门就是关闭表那四行，头逼着倾向早点名；它是倾向不是阶段，不写不算错。`去向：` 与 `审查：` 也住状态行：`去向` 在结论确定时写（issue 的 `待落地` 或 `推敲中 → 已结`、bug 的 `修复落地` 出口），`审查` 在出口前记；两者都不改阶段。

`pnpm verify`（Gate 15，`checks/gates/docs-collab.ts` + `checks/gates/backlog-ledger.ts`）机械互查：活跃 `issues/` 的 frontmatter `status:`、双向索引、行内/独立 `可关闭：是` 或已结卡滞留活跃区拦截及切片台账未竟项拦截，活跃 `research/` 目录双向索引，活跃 `bugs/` 的 frontmatter（`status`/`severity`/`opened`）、`P0/P1/P2` 严重级闭集、双向索引与 `Next BUG ID` 单调水位线（取磁盘与 `_archive/ledger.json` 最大值），以及 `_backlog/triggers.md` 活链与 `_archive/{fixed_bugs,settled_issues,research}/README.md` 弟兄索引一致性。其余状态行镜像、`毕业：` 闭集与 `## 修好定义` 非空由翻转守卫与人工/语义审查把关。归档卡的历史状态行不回填也不复查——位置与 frontmatter 已经钉住它们，历史行是记录不是漂移。

## 文件与目录

| 位置 | 放什么 | 文件约定 |
|---|---|---|
| [issues/](issues/README.md) | 尚未结束的问题 | `YYMMDD-<slug>.md`；新卡正文可写 `Feature` / `Task` / `未定`，旧卡不回填 |
| [bugs/](bugs/README.md) | 这次不修的缺陷 | `BUG-<编号>-<slug>.md`（整数编号，999 之后照常进四位）；下一个号在其 README |
| [research/](research/README.md) | 卡片需要的较长依据 | 按研究题分目录 `YYMMDD-<slug>/`；题名页带 `status`/`opened` 与 `> 状态 / 问题 / 消费者 / 产出的卡 / 结论`，材料 `YYMMDD-<slug>.md` |
| [methods/](methods/README.md) | 各步骤按需使用的方法 | 留在原处，持续改进 |
| [ledgers/](ledgers/README.md) | 机械对账的活账本，不是卡、不设生命周期 | [错误类别注册表](ledgers/mistake-classes.md) · [规则↔强制器对照表](ledgers/rule-enforcement.md)；`pnpm mistake:classes` / `pnpm rule:enforcement` 对账 |
| [triggers.md](triggers.md) | 工作里会自然遇到的重新讨论条件 | 延后不自动加行，按该表规则收录 |
| [_archive/](_archive/README.md) | 已离开活跃区的卡片和调研（L0 热窗 + L1 `ledger.json` + L2 Git 历史按需还原） | 子目录区分有结论、叫停、已修和待修 |

新文件的 frontmatter 在各目录 README 的 `frontmatter` 节。问题、缺陷与研究题名页第一项是 `status`；研究材料第一项是 `topic`、第二项是 `intent`，材料不装 status。各 README 的清单须与目录一致，结构、滞留活跃区的 `可关闭：是` 卡与入口链接由 `pnpm verify`（Gate 13/15）检查。

状态行带 🔒 的卡，只有用户能判定触发，详见 [问题卡规则](issues/README.md)。归档默认不展开阅读；仍在盘热窗内的条目从链接打开，已出树的历史条目通过 `pnpm backlog:history <id>` 从 L1/L2 按需还原（规则见 [`_archive/AGENTS.md`](_archive/AGENTS.md)）。
