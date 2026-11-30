---
status: 待落地
opened: 2026-11-30
---

# 把决策库的准入门槛换回标准原文：「能写成 RFC 的样子」是定义，不是门槛

> 立卡：2026-11-30 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：否
>
> **本卡可独立阅读**：结论、证据原文、对照表与可迁移的判定方法都在卡内，不依赖本仓其它文件。卡内路径均为 `dsh-smart-assistant` 仓的相对路径；移植到别的仓库时，把路径替换为你自己的对应文件。

## 摘要

一个仓库的「决策库」（Agent Note / ADR / 设计决策记录）总会有一条准入门槛。排查后发现：**门槛写成「能不能成为一份 RFC」是无效的**——那是**自证条件**，任何改动都能凑出那个形状；而标准原文（DSH，`vendor/dsh`）把 RFC 当**定义**（这是什么文档），把门槛写成**他证条件**（代码、测试、现有文档解释不了）。

更麻烦的是第二层：本仓的准入节在「整体照搬上游」的声明下，混进了一套**没有出处**的本地判据（「留存四判据」），而且它已经被**五个落点**引用，成了事实上的合同。所以这不是改一段话，是拆一条已经长进流程的规则。

## 背景与术语

- **Agent Note**：本仓的决策记录库 `notes/`。一篇 note 记录「当初为什么这样取舍、被什么击败、放弃了什么、必须验证什么」，按 `{lifecycle}/{class}/yyyy-mm-dd-topic.md` 存放；`lifecycle` ∈ `proposed | implemented | rejected`（外加减 `archived` 冻结层），`class` ∈ `feature | bug-fix | simplification | architecture | process | testing`。
- **DSH / `vendor/dsh`**：本仓钉住的上游源码子模块。本仓的 note 体系是整体照搬它来的；它在此基础上被反复敲打过（数百篇活跃 note、近千篇冻结归档），因此被当作「标准」。
- **RFC**：Request for Comments。DSH 用它**描述 note 的身份**，不是判定条件。
- **自证条件 / 他证条件**（本卡的核心区分）：
  - 自证：作者单方面就能满足（写成某种形状、够长、有大纲、改了 N 个文件、加了测试）；
  - 他证：必须由文档之外的事实来回答（仓库里别处能不能解释、有没有一个真实的人会反对、这次改动是否非平凡）。

## 判定：用户命题的对与不对

用户命题：「note 过线的铁律就是它能不能成为一个 RFC。」

| 命题 | 标准原文 | 判定 |
|---|---|---|
| note 的身份是 RFC | `vendor/dsh/.agents/notes/AGENTS.md` 第 3 行：**"Agent Notes are effectively RFCs written by agents: durable proposals and decision records that preserve rationale, alternatives, consequences, and required verification."** | **对**。注意 `effectively`（"实际上"是让步语气）与**四个内容**：理由、备选、后果、必须验证什么。RFC 是容器名 |
| 「能不能成为 RFC」是过线铁律 | 标准里没有这句话。准入在 `vendor/dsh/.agents/notes/README.md` § When to write one：**"Add or update an Agent Note in the same PR only for lasting decision rationale that code, tests, and existing documentation do not explain."** | **不对**。这句话的判据指向仓库的**另外三样东西**，不在文档自身 |

一句话：**RFC 回答「它是哪种文档」，「三样东西解释不了」回答「要不要写」。** 两者都在标准里，但位置不同。把前者说成后者，规则会滑向「没有内容也要凑一个大纲」——与「别什么都塞进决策库」正好相反。

## 证据 A：标准原文（§ When to write one，四段全文）

原文照录（英文为权威；括号内为要点译）：

1. > "Add or update an Agent Note in the same PR only for lasting decision rationale that code, tests, and existing documentation do not explain. A proposal for substantial future work starts in `proposed/`; a decision already made starts in `implemented/`. Pick the class folder that matches the decision."
   （只为「代码、测试、现有文档都解释不了的持久决策理由」新增或更新；实质性的未来工作进 `proposed/`，已做出的决定进 `implemented/`；选匹配的 class。）

2. > "Updating the Agent Note that already owns the decision satisfies the rule; do not create a duplicate. Mechanical or local edits, including local UI presentation and interaction changes, are exempt. An Agent Note is never edited into a *different decision*: supersede it with a new one, and keep both notes cross-linked unless the old note is later fully consolidated under the rule below. Editing an `implemented/` Agent Note to track where its existing decision lives is required, not forbidden."
   （就地更新即满足，不得重复建档；机械与局部改动豁免；不得把 note 编辑成另一个决定；**为了让 note 跟上事实而编辑它，是被要求而非被禁止**。）

3. > "An implemented Agent Note that is fully superseded may be consolidated into the current owning note and deleted. Before deletion, the owner must preserve every unique rationale, alternative, consequence, required verification, and named coverage gap; repair every inbound link; … Partial supersession does not qualify: keep both notes cross-linked and update every fact that remains current. Consolidation must not rewrite the old file into its opposite or rely on git history as the only copy of rationale."
   （完全取代才可合并删除；合并方必须保住每一条独有理由、备选、后果、验证义务与具名覆盖缺口；部分取代不算。）

4. > "A feature-addition note may be consolidated into the later removal note only when the feature is absent from production code, configuration, schemas, durable or wire formats, migration, and compatibility behavior; no current documentation presents it as available; and no test exercises it as supported behavior. … Removing one transport, default, implementation, or presentation is partial supersession, as is any surviving durable data or compatibility handling."
   （**feature 的负向证明**：只有功能从生产代码、配置、schema、持久/线缆格式、迁移、兼容行为里全部消失，才可被移除 note 吸收；部分取代不算。）

## 证据 B：本仓现行准入节（原文摘录）

`notes/README.md` § 何时写一条 note 现在是这些段落叠在一起：

- 准入句（同证据 A 第 1 段前半）+ `proposed/`/`implemented/` 分流；
- **「留存四判据」**：「写之前先过留存四判据——只有未来改动容易触发下列之一时，才值得留一篇 note：① 走回已经否决的死路；② 看着现代码自行编造动机；③ 留下没人说得清保护什么的约束，或误删一道仍在护盘的约束；④ 必须翻 git 历史才能搞懂为什么。」
- 就地更新 / 豁免 / 不得改成另一个决定（同证据 A 第 2 段）；
- 「什么不算 note」本地路由表（缺陷→缺陷卡；验收流水→收口卡；现态→`docs/`；一次性调研→调研区）；
- **判断口诀**：「note 记『为什么当初这样取舍、放弃了什么』；凡是会随一次重跑而失效的东西，都不是 note。」
- 「怎么放」五步（第 1 步是「先过四判据」）；
- 合并规则压缩版（同证据 A 第 3 段）。

## 证据 C：自创判据的出处核查

- 在 `vendor/dsh`（标准）、`_digested`（语料）、`_faq_on_digested`（下游解答）三处搜「留存四判据」的四条关键词（死路 / 编造动机 / 说不清的约束 / 翻 git 历史），**零命中**。
- 它的来历有本仓自述：采纳 note 的 Problem 写着「本仓的 `notes/` 长期只有四个扁平目录……和一份『留存四判据』，此外全靠自觉」——它诞生于采纳之前，是本地旧约定。
- 同一篇 note 又声明「整体照搬上游……不为本仓发明变体」。**两句话互相矛盾**：形状照搬了，判据没有。
- 对照组：下游语料记载，上游早期曾要求 "Every non-trivial change MUST add or update at least one Agent Note"，后因「几乎任何改动都能自证非平凡」而被正式废除（二级来源，commit `730bcc7c85`）。这正是自证条件失效的实证。

## 对照表 A：准入节逐段（本卡的 S1 产物）

| # | 标准四段 | 本仓现状 | 判定 |
|---|---|---|---|
| U1 | 准入一句（三样东西解释不了） | `notes/README.md:43` 前半 | **忠实**（本节唯一被完整保住的句子） |
| U2 | `proposed/` / `implemented/` 分流 | `:43` 后半 | 忠实，丢了 `substantial` |
| U3 | 选 class | 不在准入节，挪到「怎么放」第 3 步 | 位移（不算错，但准入节缺一环） |
| U4 | 就地更新即满足，不得重复 | `:52` | 忠实 |
| U5 | 机械与局部改动豁免（含本地 UI 呈现与交互） | `:52` | 忠实 |
| U6 | 不得编辑成另一个决定，取代需互链 | `:52` | 忠实 |
| U7 | **为了让 note 跟上事实而编辑它，是被要求而非被禁止** | 准入节缺失（只在 `notes/implemented/AGENTS.md` 有） | **缺**。这条是「事实随交付更新」与「决策只读」之间的解法；缺了它，读者会以为改事实违规 |
| U8 | 合并规则（含验证义务与具名覆盖缺口） | `:76` | 忠实压缩。中文对侧与 sidecar 本仓不存在，省略合理 |
| U9 | **feature 删除的负向证明** | **整段缺失** | **缺**。`feature` 是本仓最大类（12 篇里 5 篇）；没有它，feature note 只会叠加，永不退场 |
| L1 | — | 留存四判据 | **本地新增·无出处** |
| L2 | — | 「什么不算 note」表 | 本地新增。三行是本地层的「写到哪儿」（合理），一行是 U5 的复述 |
| L3 | — | 判断口诀 | 本地新增·无出处 |
| L4 | — | 「怎么放」五步 | 本地编排（第 1 步依赖 L1） |

读法：**标准四段里保住两段、压缩一段、缺两段，另外自己加了三块。** 缺的两段都直接决定流入量——U7 影响事实维护，U9 影响最大类的退出。

## 对照表 B：准入纪律在全仓的落点（本卡的 S1 产物）

| 落点 | 现在写的（摘录） | 判定 |
|---|---|---|
| 根 `AGENTS.md` 第 11 条 | 「只在有**持久决策理由**时才建 Agent Note——机械改动与局部改动豁免」 | **忠实**，且未提四判据 |
| `notes/README.md`（准入句） | 见 U1 | **忠实** |
| `notes/README.md`（四判据） | 见 L1 | **无出处（源）** |
| `notes/AGENTS.md` | 「都没有才过 `README.md` 的四判据」 | 引用无出处物 |
| `_backlog/AGENTS.md`（去向节） | 「都没有，才轮到 `notes/README.md` § 何时写一条 note 的四判据」 | 引用无出处物 |
| `_backlog/methods/issue-to-note.md` §0 | "not owned, and all four retention tests … hold" | 引用无出处物 |
| `.agents/skills/agent-note-judgment/SKILL.md` §1 | "a future change could trigger one of the four mistakes in `notes/README.md`" | 引用无出处物 |
| `docs/AGENTS.md`（一层一个家） | 「Agent Note：为什么这样取舍、被什么击败、放弃了什么、必须验证什么」 | **忠实于标准的四个内容**——可作重写后的锚 |

结论：**唯一的忠实锚不在 `notes/` 自己家里，而在 `docs/AGENTS.md`。** 重写时应以它作对照，把准入节拉回同一句话的展开。

## 可迁移的结论与用法（泛化部分）

### 三条结论

1. **准入判据必须是「他证」的。** 自证条件当门槛等于没有门槛：任何改动都能自证「非平凡 / 值得记 / 有取舍」。可用的他证条件只有一类——**指向文档之外的事实**：代码、测试、现有文档能不能解释；有没有一个真实的使用者会反对；这次改动是否改变了某个边界。DSH 的准入句就是这种形状。
2. **本地判据一旦被引用，就变成合同。** 一处新增 → N 处引用 → 删除成本变成「改 N 个文件」→ 它比标准活得更久，并在下一次迁移中伪装成标准被一起搬走。所以任何「我们加」的判据必须带出处标注；没有出处的，退场。
3. **形状可以照搬，判据不行。** 目录、骨架、门禁是可移植的形状；准入判据回答的是「这个仓库里什么叫解释不了」，它与文档分层、测试密度、评审文化绑定。照搬形状、自写判据是合法的——但必须诚实标注，否则就会出现本案这种「一边写整体照搬，一边把本地旧习惯塞进准入节」。

### 四步复用流程（任何仓库可用）

1. **定位标准原文**：找到你声称遵循的那份规则文件与具体章节，**不读二手解读**（下游語料、博客、FAQ 都会掺入自己的概括）。
2. **逐句对照**：把标准那一节与你的实现并排，逐条打三档——`原文有` / `我们加` / `我们删`。不要按段落对齐，按**句子**对齐。
3. **审「我们加」的每一条**：它回答的是「写到哪儿」（本地层的路由，如缺陷卡、验收台账、现态文档）还是「要不要写」（判据）？前者保留并在文中标明是本地层；后者没有标准出处就退场，**不要降级成"读法"**——保留即复活。
4. **把「我们删」的每一条补回来，或写明为什么不适用**（例如双语对侧、sidecar 在单语仓不存在）。缺失比新增更危险：新增看得见，缺失看不见。

### 本卡的适用范围

适用于任何「决策日志 / ADR / 设计记录」的准入规则审计，不限技术栈。判断标准不依赖 DSH 的目录形状；DSH 只是本卡的证据来源。

## 方案与取舍

- **采：以标准四段为骨架逐句重写准入节。** 顺序照原文，不重排：准入 → 更新与豁免 → 合并 → feature 负向证明。U3（选 class）留在「怎么放」，但在准入句里补指针。
- **采：补齐 U7 与 U9。** 前者一句话；后者是整段，含「部分取代不算」与移除方必须保住的内容。
- **采：四判据与口诀退场。** 不保留、不改写成「读法」——它的四条是「未来会犯的错」的举例，已被 U1 覆盖。
- **采：五处引用同步改指。** 根因在一处，合同在五处；改一处不改其余，等于制造新的不一致。
- **采：本地路由表单独成表并标明是本地层。** 它回答「写到哪儿」，不能混进「要不要写」。
- **否：把「能不能成为 RFC」写成门槛。** 自证条件拦不住任何人，标准里也从未这么写。
- **否：新增「强制小节非空」门禁。** 标准的格式门禁只查标题存在，质量靠评审；加一条标准没有的机械面，等于在「照写标准」之外自创执行层。
- **缓：下游 FAQ 的两条自检**（「半年后维护者会不会踩坑」「会不会刚合入就该归档」）确有价值，但它是二手解读、不是标准；若引用必须标注来源与「非标准」身份。

## 验收标准

| # | 标准 | 证据 |
|---|---|---|
| AC-1 | 对照表 A/B 贴卡，逐句可对 | 本卡两张表 |
| AC-2 | 准入节 = 标准四段，逐段一一对应，无遗漏无新增判据 | 重写后逐段对照；U7、U9 各有独立落点 |
| AC-3 | 四判据与口诀在活跃树零命中；五处引用全部改指同一处 | `git grep` 关键词零命中（历史归档与本卡除外） |
| AC-4 | RFC 定义句与四内容一致，`required verification` 明确落在 `## Testing` 小节 | `notes/AGENTS.md` 定义句 + `## Testing` 定位 |
| AC-5 | 采纳 note 就地更正：补 U7/U9 的采纳事实，并声明本次修正 | 采纳 note 的 Decision 与备选节 |
| AC-6 | 不新增门禁；机械地板绿 | `checks/` 无 diff；`node checks/verify/run.mjs --fast` 16/16 |
| AC-7 | 用三个真实样本校准新判据，答案唯一且与既有 note 一致 | ① 本轮正文引用门禁（该写 `process`）② bug 卡收尾（默认不写）③ 树深度裁决（该写 `architecture`） |

## 本仓锚点（本地导航；移植时删除）

- 标准：`vendor/dsh/.agents/notes/AGENTS.md`（定义）· `vendor/dsh/.agents/notes/README.md` § When to write one（准入）
- 现行实现：`notes/README.md` § 何时写一条 note · `notes/AGENTS.md` · `notes/implemented/AGENTS.md`
- 引用落点：`_backlog/AGENTS.md` · `_backlog/methods/issue-to-note.md` · `.agents/skills/agent-note-judgment/SKILL.md`
- 忠实锚：`docs/AGENTS.md`（一层一个家）

## 下一步

S1（两张对照表）已完成。S2 起需要用户点头：先重写准入节，再同步五处引用，最后用 AC-7 的三个样本回读——若标准在某个样本上给不出唯一答案，说明重写引入了新的含混，就地返工。
