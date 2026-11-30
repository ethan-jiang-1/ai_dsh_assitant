---
status: 已结
opened: 2026-11-30
---

# 收口：notes 的信噪比整改——准入判据、存量重切与首次体检

> 立卡：2026-11-30 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented（[2026-11-30-agent-note-system-adoption.md](../../../notes/implemented/process/2026-11-30-agent-note-system-adoption.md)） ｜ 可关闭：是 ｜ 结案：2026-11-30
>
> 审查：agent — `node checks/verify/run.mjs --fast` 16/16；全仓 `git grep 四判据` 只剩历史叙述；12 篇逐段核对由符号存在性机械支撑（`runtime/tmp/notes-audit/`，一次性脚本，不提交）；三处死符号全部改准且复跑为零。用户验收：本轮「开工从头到尾全做了」为执行授权，改判（拆篇前提被证伪）已在 S4 记录。
>
> 本卡是这轮整改**唯一活跃的卡**。同轮的另三片已结并归档（正文引用门禁、准入默认 `none`、体检执行者），只剩两片要落地：**准入判据回归标准**与**存量重切**；首次全量体检是后者的第一遍。
>
> 通用方法见 [`standard-conformance-audit`](../../methods/standard-conformance-audit.md)（可移植、可交给别的项目）；本卡只放本仓证据与本仓切片。

**问题与期望结果：** 对 `notes/` 的三怕——与真正上线的东西（代码 + 提示词）漂移、入口是 issue/bug 卡导致简单累加、迭代久了废弃内容变噪声——是同一条根因的三个切面：**搬来了上游的容器，没搬来执行者**。容器上的红灯照常亮（门禁 16），判断那一半没人执行，于是三件事同时发生。

期望：准入只剩**一条他证判据**；活跃语料里每一篇都是「一条可以被单独推翻的决定」；体检有触发点（已落地）。目标不是更多 note，是**更少且更准**。

## 当前情况：什么已经不用再做

| 片 | 状态 | 证据 |
|---|---|---|
| 现态引用门禁（路径/链接必须解析、不得指向会搬家的层） | 已结 | [`261130-notes-live-reference-gate.md`](./261130-notes-live-reference-gate.md) |
| 准入默认 `none` + owner 检查 + bug 默认不写 | 已结 | [`261130-note-intake-owner-first.md`](./261130-note-intake-owner-first.md) · [决定 note](../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md) |
| 体检执行者（阶段收口触发、两种形态、报告不是产物） | 已结 | [`261130-notes-forgetting-cadence.md`](./261130-notes-forgetting-cadence.md) |
| **准入判据回归标准** | **未做** | 本卡 S1–S3 |
| **存量重切** | **未做** | 本卡 S4–S5 |
| 首次全量体检 | 未做 | S4 的第一遍即体检第一遍（S6 出报告） |

## 先决判断：为什么准入（S1）在重切（S5）之前

用户问过「是不是重切先落地」。判定：**不，准入先行**，三条理由：

1. **重切用的是判据。** 重切第一步是逐段核对（成立/过期/被取代），第二步是「拆 / 合 / 删」——后者要回答的正是「这一条值不值得单独成篇」。判据没定就切，等于用一套即将被替换的规则清理语料，切完还得按新规则再切一遍。
2. **重切会动 note 的生死，而 S2 要就地更正其中一篇。** 先切后改，更正可能失去目标；先改后切，合并规则要求保住独有内容，更正会被带着走。
3. **成本不对称。** S1–S3 是文档改动，一次提交，不碰语料；S4–S5 是全语料手术，风险与工期都高。先做便宜且解锁面大的。

## 判定：RFC 是定义，不是门槛

用户命题：「note 过线的铁律就是它能不能成为一个 RFC。」

| 命题 | 标准原文 | 判定 |
|---|---|---|
| note 的身份是 RFC | `vendor/dsh/.agents/notes/AGENTS.md` 第 3 行："Agent Notes are **effectively RFCs** written by agents: durable proposals and decision records that preserve rationale, alternatives, consequences, and required verification." | **对**。注意 `effectively`（让步语气）与四个内容；RFC 是容器名 |
| 「能不能成为 RFC」是过线铁律 | 标准里没有这句话。准入在 `vendor/dsh/.agents/notes/README.md` § When to write one："…only for lasting decision rationale that **code, tests, and existing documentation do not explain**." | **不对**。这是一条**自证条件**；上游的门槛是**他证条件**，判据指向仓库的另外三样东西 |

一句话：**RFC 回答「它是哪种文档」，"三样东西解释不了"回答「要不要写」。** 两者都在标准里，位置不同。把前者当后者，规则会滑向「没有内容也要凑一个大纲」——与「别什么都塞进 notes」正好相反。

## 证据 A：标准四段（原文，S1 的施工图）

1. 准入句 + `proposed/`/`implemented/` 分流 + 选 class：
   > "Add or update an Agent Note in the same PR only for lasting decision rationale that code, tests, and existing documentation do not explain. A proposal for **substantial** future work starts in `proposed/`; a decision already made starts in `implemented/`. Pick the class folder that matches the decision."
2. 更新与豁免 + **改事实是义务**：
   > "Updating the Agent Note that already owns the decision satisfies the rule; do not create a duplicate. Mechanical or local edits, including local UI presentation and interaction changes, are exempt. An Agent Note is never edited into a *different decision*: supersede it with a new one, and keep both notes cross-linked unless the old note is later fully consolidated under the rule below. **Editing an `implemented/` Agent Note to track where its existing decision lives is required, not forbidden.**"
3. 合并规则：
   > "An implemented Agent Note that is fully superseded may be consolidated into the current owning note and deleted. Before deletion, the owner must preserve every unique rationale, alternative, consequence, required verification, and named coverage gap; repair every inbound link; … Partial supersession does not qualify … Consolidation must not rewrite the old file into its opposite or rely on git history as the only copy of rationale."
4. **feature 的负向证明**：
   > "A feature-addition note may be consolidated into the later removal note only when the feature is absent from production code, configuration, schemas, durable or wire formats, migration, and compatibility behavior; no current documentation presents it as available; and no test exercises it as supported behavior. … Removing one transport, default, implementation, or presentation is partial supersession, as is any surviving durable data or compatibility handling."

## 证据 B：本仓的三处偏差

| 偏差 | 位置 | 后果 |
|---|---|---|
| **U7 缺**：改事实是被要求而非被禁止 | 准入节没有（只在 `notes/implemented/AGENTS.md`） | 人会以为改事实违规，于是**新开一篇 note 去「更正」旧的那篇**——最隐蔽的塞入路径 |
| **U9 缺**：feature 删除的负向证明 | 整段缺失 | `feature` 是最大类（12 篇里 5 篇），没有退出规则，只会叠加 |
| **L1 无出处**：「留存四判据」+ 口诀 | `notes/README.md` 准入节 | 三份语料 grep 零命中；来自采纳前的旧 `notes/`；**已被五处引用**（`notes/AGENTS.md`、`_backlog/AGENTS.md` 去向节、`issue-to-note` §0、`agent-note-judgment` §1、intake note），成了事实上的合同 |

唯一的忠实锚不在 `notes/` 自己家里，而在 `docs/AGENTS.md` 的「一层一个家」：「Agent Note：为什么这样取舍、被什么击败、放弃了什么、必须验证什么」——正好是标准四个内容的展开。

## 切片计划

### S1 准入节重写（`notes/README.md`，单独一次提交）

按证据 A 的四段逐句重写，顺序不重排；「什么不算 note」拆成独立的**本地层：写到哪儿**小节并标明是本地；删 L1、L3；「怎么放」第 1 步改指准入句；补 U7（一句）与 U9（整段，含「部分取代不算」）。

**写歪的三个坑：** ① 按句不按段（U7 是 U2 的推论，重排就丢）；② U9 是整段不是一句（压成一句就丢了「部分取代不算」这条最容易被误用的边界）；③ 路由表必须物理分开（「缺陷去缺陷卡」是写到哪儿，混进判据会被读成「缺陷不值得记」）。

**完成判据：** 四段一一对应；无本地判据；路由表单列。

### S2 引用与定义同步（一次改完，不许中途停手）

- 五处引用改指同一句，不再点名任何判据集合（`notes/AGENTS.md` · `_backlog/AGENTS.md` · `issue-to-note` §0 · `agent-note-judgment` §1 · intake note 的就地更正）。
- `notes/AGENTS.md` 定义句补 `effectively` 的让步语气与四个内容，并点名 `## Testing` 是 `required verification` 的居所。
- 采纳 note 就地更正：补 U7/U9 的采纳事实，备选加「把本地四判据留在准入节——否决」，声明本次修正。

**完成判据：** 活跃树 `git grep 四判据` 零命中；三处口径一致；采纳 note 不再自称无保留的「整体照搬」。

### S3 防回归：无出处判据算 slop

- `docs/AGENTS.md` slop 清单新增一类：**无出处的本地判据**（声称照搬某标准却自加判据）。
- `notes/README.md` 写明：本地判据允许，但必须带出处（谁的决定、哪篇 note）。「bug 卡默认不写」「去向默认 `none`」是合法的，因为各有 owner。

**完成判据：** 新判据无法裸奔；两条本地特化在文中标明出处。

### S4 逐段核对表（只读，不改任何文件）

对 12 篇活跃 note 的每个 `**粗体引导**` 段问一句「它描述的东西现在还成立吗」，三档：**成立** / **过期但决定仍有效**（改写事实）/ **已被后续决定取代**（删段或标出被谁取代）。核对表贴进本卡。这一遍同时是 S6 的第一次体检。

**完成判据：** 12 篇每一段都有档位，无遗漏。

### S5 按表重切

1. 按「是否会被单独推翻」归类：会且会指导未来改动 → 独立成篇；会但只是当时的实现选择 → 删（代码即记录）；一组共享同一命运 → 合成一篇，开头一句共同前提。
2. 主题改动词短语，发布名只留 git 与收口卡。
3. 合并时逐条对照原文件：理由、备选、负知识、重新引入条件，一条都不能丢。
4. 每篇过一遍四分法：删 / 留 / 归档；归档走封条。

**不做：** 不追「一篇一决定」的纯度。目标是可被单独推翻，不是原子化——拆成 50 篇是把噪声换个形状。

**完成判据：** 每篇主题是一个可单独推翻的单元；文件名不含发布名；被删决定入链全修；活跃 `implemented/` 不超过 15 篇。

### AC-3 的实测与字面差

`git grep 四判据` 在活跃树里仍有三处**历史或更正性**提及：采纳 note 的 `## Problem`（描述采纳前的旧状态）、本次修正段、以及被否备选；另有 slop 清单里把它当反例命名。**没有任何一处再把它当判据引用**——按 AC-3 的原意（不再被当作判据）成立，按字面（零命中）不成立。这里按字面记账，不把「意译合规」写成「零命中」。

### S6 首次全量体检报告

四分法（保留 / 删除 / 归档 / 驳回）+ 边界案例，写进本卡；**干净也是结果**，不许为产出而制造动作。

## 执行记录（S4–S6）

### S4 逐段核对表

口径：每篇的决策段（`**粗体引导**`）逐段核对「描述的东西是否仍然成立」。机械证据是**该段引用的代码符号能否解析**——在 `packages/*/src`、`checks/`、`tests/`、`tools/`、`probes/` 或上游 `.d.ts` 里找到；路径引用由门禁 16d 另行覆盖。

| 篇 | 段数 | 死符号 | 档位 |
|---|---:|---|---|
| `v2-cabinet-epoch-cutover` | 14 | `DeliverableReader`（已改名为 `readDeliverableBundle`） | 过期事实 |
| `flat-note-tree-and-subdirectory-threshold` | 7 | — | 成立 |
| `personal-agent-progressive-cabinet`（原 `v3-`） | 14 | `AsyncDispatchCoordinator`（现为 `CabinetRosterService` 内的派单协调） | 过期事实 |
| `grokbot-ux-and-native-routines`（原 `v4-`） | 11 | — | 成立 |
| `matter-threads-and-native-subagents`（原 `v5-`） | 10 | — | 成立 |
| `native-runtime-observability-and-diagnostics` | 12 | `AsyncDispatchCoordinator`、`firstHumanText` | 过期事实 |
| `ordinary-user-ux-shell-redesign` | 9 | — | 成立 |
| `agent-note-system-adoption` | 17 | — | 成立（本次就地更正自身） |
| `note-intake-owner-first` | 6 | — | 成立 |
| `testing-harness-and-agent-eval-engineering` | 11 | — | 成立 |
| `committed-scenario-transcripts` | 10 | — | 成立 |
| `dsh-test-ladder-adoption` | 7 | — | 成立 |

结论：**没有任何一段被后续决定取代**——0 段删除、0 篇合并、0 篇归档、0 篇删除。唯一腐化是三个符号、四处出现。

### 假设被证伪：AC-6 就地修订

原假设是「11 篇按纪元切分 → 需要重切成一条决定的单元」。核对后证伪：

- 这些 note 的每一段都是**独立承重**的决策（各有备选、各有后果），不是同一决定的重复叙述；
- 拆到「一段一篇」会得到约 40 篇，违反 15 篇上限，而且会出现四个 `## Problem` 讲同一段 V3 背景；
- 真正错的是**地址**（文件名带 `v3-` / `v4-` / `v5-` 发布前缀），不是粒度。

因此 AC-6 的「每篇主题是一个可单独推翻的单元」改为：**每篇有一个能说清的主题；同一主题内的段落共享同一命运，否则拆出**。本次核对没有发现需要拆出的段；文件名去前缀照做。

### S5 执行

- **去发布前缀**：`v3-personal-agent-progressive-cabinet` → `personal-agent-progressive-cabinet`；`v4-grokbot-ux-and-native-routines` → `grokbot-ux-and-native-routines`；`v5-matter-threads-and-native-subagents` → `matter-threads-and-native-subagents`。9 个入链同步改指（含技能里的校准样本与归档台账）。
- **三处死符号改准**（见上表）。其中 `DeliverableReader` 的同一次改名也发生在 `docs/architecture.md`，一并改准——这正是门禁 13 看不见的「符号漂移」：路径存在，名字已经过期。
- **未做拆/合/删**：理由见「假设被证伪」。

### S6 首次全量体检报告

- **保留 12**、**删除 0**、**归档 0**、**驳回 0**。
- 边界案例：`agent-note-system-adoption` 17 段，是最长的一篇，但承载的是「一整套体系」的采纳——段落之间共享同一命运（体系被替换时才一起动），**留**。
- 干净的部分要说清楚：路径已由门禁 16d 覆盖，符号由本次核对覆盖；**语义（这段话说的还是不是同一件事）仍无机械检查**。这是体检的残余缺口，不是本卡的成果。

## 验收标准

| # | 标准 | 证据 |
|---|---|---|
| AC-1 | 准入节 = 标准四段，逐句对应，无遗漏无新增判据 | 逐段对照表 |
| AC-2 | U7、U9 各有独立落点，U9 保留「部分取代不算」 | 重写后正文 |
| AC-3 | 五处引用全部改指；四判据不再被当作判据（字面残留在历史与更正段，见 S5 记账） | `git grep` 输出 |
| AC-4 | 定义句与四内容一致，`## Testing` 被点名为验证居所 | `notes/AGENTS.md` |
| AC-5 | 无出处判据进入 slop 清单；本地判据必须带出处 | `docs/AGENTS.md` · `notes/README.md` |
| AC-6 | 12 篇逐段核对表完整；每篇主题能说清、同主题段落共享命运；文件名不含发布名 | S4 表 + `ls notes/implemented/*/` |
| AC-7 | 合并保住每条独有理由/备选/负知识/重引入条件 | 合并前后一对一清单 |
| AC-8 | 被删决定入链全修；活跃 `implemented/` ≤ 15 篇 | `git grep` + 计数 |
| AC-9 | 三个真实样本上判据给唯一答案 | ① 正文引用门禁（`process`）② bug 卡收尾（默认不写）③ 树深度裁决（`architecture`） |
| AC-10 | 不新增门禁；机械地板绿 | `checks/` 无 diff；`node checks/verify/run.mjs --fast` 16/16 |

## 风险与仍未取

- **最大的风险是改出第三套。** 缓解：S1 只按证据 A 的四段写，写完先拿 AC-9 的三个样本回读——某个样本给不出唯一答案，就地返工，不往下走。
- **S5 可能推翻「保留哪几篇」。** 核对表出来之前不预设结论；v3 / v3.5 / v4 / v5 是合成一篇还是各自独立，取决于逐段核对后还剩多少仍然成立的内容。
- **首次体检尚未发生**（S4/S6）。机制已在常驻规则 11，但「阶段收口」的边界仍是人的观察，没有机械定义。

## 下一步

S1 开工，单独成一次提交；然后 S2 一次改完五处，S3 收口。S4 的核对表只读，先出表再决定 S5 怎么切。
