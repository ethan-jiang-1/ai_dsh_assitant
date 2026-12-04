# Agent Note: 采纳上游的 Agent Note 体系，并撤掉决策的第二个家

Status: implemented

## Problem

本仓的 `notes/` 长期只有四个扁平目录（`proposed/` · `implemented/` · `archived/` · `rejected/`）和一份「留存四判据」，此外全靠自觉。跑了几个纪元之后，问题不是「没东西记」，而是**记下来的东西在腐烂且无人发现**：

1. **一套语料、六种骨架**——同期 9 篇 implemented note 用了 `## 问题与动机` + `## 已落地决定` + `## 最终实跑验收证据`、`## 为什么这样取舍`、`## 真实比较过的选择` 等多种自创骨架；没有机械校验，读者无法按位置跳读。
2. **备选只在部分 note 里**——「为什么没选另一条路」写在 4 篇里（且用了 3 个不同标题），另 5 篇完全没有；而备选恰恰是 note 唯一不可替代的内容。
3. **活着的 note 在说谎**——`implemented/` 的一篇当时写着「客户端 `<1,000` 行 / 实测 953 行」，而客户端当时已 2,178 行（预算后来两次上调，真源在 `docs/policy.md`）。没有任何力量要求 note 与交付同步，于是它烂了一周没人提。
4. **验收流水住进 note**——提交 SHA、测试套件数、CDP 截图路径、盲审裁决、切片编号（`S1..S5`、`V4-D2`）都写进 note；这些数字几天就过期，而真正的理由被它们埋住。这正是「迭代多了不断积累」的体感来源。
5. **一个决定三个家**——`notes/implemented/`、`docs/` 下一份把每条决定压成一行摘要再加链接的决定索引、`docs/contracts/*.md` 各存一份；那份索引还自称是权威。三份必然漂移，且没人知道哪份是权威。
6. **没有删除路线**——只有「写」和「归档」，所以纯机械的、局部 UI 的记录永远留着，语料只增不减。

## Decision

**整体照搬上游 `vendor/dsh/.agents/notes/` 的体系**，不为本仓发明变体。上游用它管理三百余篇活跃 note 与九百余个冻结归档主题，一套规则被长期敲打过；本仓的问题正是「自己发明一套轻量版」。

**路径即元数据。** 目录改为 `{lifecycle}/{class}/yyyy-mm-dd-topic.md`，lifecycle 封闭为 `proposed` / `implemented` / `rejected`（`archived` 独立），class 封闭为 `feature` / `bug-fix` / `simplification` / `architecture` / `process` / `testing`。禁中心化 `INDEX.md`。规则住在本仓的 [`notes/README.md`](../../../notes/README.md)（上游原文在 `vendor/dsh/.agents/notes/README.md`），代码住在 [`checks/gates/notes.mjs`](../../../checks/gates/notes.mjs)。

**格式机械校验。** 头部块固定为 `# Agent Note: <title>` / 空行 / `Status: …` / 空行；`Status:` 三种文法由目录交叉校验；正文首段必须是 `## Problem`；`implemented/` 必须有 `## Decision` 与 `## Consequences`，并禁止提案期标题（`## Proposal`、`## Plan`、`## Migration plan`、`## Acceptance criteria`）；`## Alternatives considered` **每篇强制**。全部折进**门禁 16**，不新开第 17 条。

**准入按上游原文，不自加判据。** 准入只用上游那一句——代码、测试与现行文档解释不了的持久决策理由——本仓不再自加判据。同步补回两条此前遗漏的原文：**为了让 note 跟上已交付的事实而编辑它，是被要求而非被禁止**；以及 **feature 被移除时的负向证明**——功能必须从生产代码、配置、schema、持久或线缆格式、迁移与兼容行为里全部消失，且无现行文档称其可用、无测试把它当作受支持行为，才能被移除 note 吸收，部分取代不算。

**本次修正。** 采纳时把本仓旧有的「留存四判据」一并留在了准入节，与「整体照搬」的声明不符：它回答的是「这份文档长得像不像记录」，任何作者都能满足，拦不住任何东西。判据已退场，现行规则见 [`notes/README.md`](../../../notes/README.md) § 何时写一条 note。

**正文引用可核验。** 门禁 16 另查 `implemented/` 正文的两件事：反引号里的仓内路径与相对链接必须解析；不得指向 `_backlog/`、`notes/proposed/` 与 `notes/archived/{class}/`——这三层都会移动，指过去就是死指针。这是「与交付保持一致」义务里唯一能机械判的那一半：此前 `docs/` 有门禁 13，而 note 正文不在任何门禁的作用域里，所以它只能靠人记得。

**归档冻结。** `archived/{class}/` 只允许「移动 + 插入 `Archived: YYYY-MM-DD`」这一种变更；`notes/archived/manifest.json` 逐文件 `sha256` 只追加，[`checks/verify/seal-notes-archive.mjs`](../../../checks/verify/seal-notes-archive.mjs)（`pnpm verify-notes-archive --write`）先证明既有封条仍然匹配再追加新哈希，门禁 16 用只读路径复核。归档 note 的出链永不检查、永不修复。封条防的是误改而非蓄意伪造：清单与内容同仓，两者被协调改写时只有 git 历史能发现——这条边界写在 [`notes/archived/AGENTS.md`](../../../notes/archived/AGENTS.md)。

**本次迁移重切过一次封条。** 归档那篇 note 的四个相对链接因目录加深（`archived/` → `archived/feature/`）而失效，第一版封条是在链接未修正时盖的。收口前把链接修好并重切封条一次——这是**迁移期的修正**，不是「封存后还能编辑」的许可：规则本身、`--write` 的拒绝路径与负例都没有放宽。

**删除路线与取代巡检。** 补回上游的两条：纯局部 UI 或纯机械改动的 implemented note 直接删除；每条新 note 必须在同一次变更里做一次取代巡检并归档符合条件的旧 note（[`agent-note-judgment`](../../../.agents/skills/agent-note-judgment/SKILL.md)）。判据仍是「未来决策价值」，不是字数或年龄。

**一个事实一个家。** 删除 `docs/` 里那份逐行摘要的决定索引——它是被上游明令禁止的中心化索引，也是「决定抄第二份」的源头；现行状态归 `docs/contracts/` 与 `docs/`，历史理由归 `notes/`，验收流水归 `_backlog` 的收口卡。`docs/AGENTS.md` 补一张「一层一个家」表格与一份 slop 清单（重复规则、越权的历史叙述、实现状态标注、手抄清单、推理流水账、`implemented/` 里的 spec 腔）。

**存量一次迁移。** 11 篇既有 note 全部按新骨架重写：决定与负知识逐条保留，验收流水与提交元数据剥离（它们在收口卡与 `docs/testing.md` 里已有家），过期事实就地改准（客户端预算改指 `docs/policy.md`，护栏清单改指门禁 2）。归档那篇只换头部并插入 `Archived:`，正文不动。

**单一语言是唯一的结构性差异。** 上游的 en/zh 双语对 + `.i18n.yaml` 逐节哈希记录服务「同时发行两个市场」；本仓产品与维护者都只有中文读者。因此 note 只有中文一种，机器 token 与小节名保持英文原样，门禁**拒绝** `.zh.md`——半采纳的双语层比不采纳更糟。

## Alternatives considered

**保留扁平四目录，只加格式门禁**——否决。class 轴是上游用三百余篇活跃 note 换来的一条结论：`architecture`（我们发布的源码怎么组织）与 `process`（围绕它的工具与门禁）混在同一个目录里，找东西只能靠搜索，「这算不算架构决定」永远需要重新吵一遍。

**保留那份决定索引，只把它降级为纯链接表**——否决。它仍然是中心化索引：重复路径元数据、让无关的 note 变更争抢同一个文件，而且只要它存在，下一个人就会往里补一行「一句话决定」。漂移的根不是摘要长度，是第二份存在。

**现在就上 en/zh 双语对与 sidecar**——否决。见上：没有第二个语言市场，配对操作只会让每次编辑变贵、文件数翻三倍。重新引入的条件写进 `notes/README.md`：开始对外发布英文文档时，按上游 `vendor/dsh/docs/i18n/README.md` 整体照搬。

**只约束新 note，存量暂不动**——否决。存量正是问题的载体：那篇写着 `<1,000` 的活 note 会继续被当作权威，而它已经错了 2.2 倍。迁移成本一次性，漂移成本是持续的。

**保留 note 里的验收流水作为「证据」**——否决。证据属于会随时间被重跑的车道（`_backlog` 收口卡、`docs/testing.md`、CI），note 属于不会被重跑的理由。把两者混在一处，就是让理由被过期数字淹没。

**把本仓自创的「留存四判据」留在准入节（标注为本地读法）**——否决。它测的是文档形状，作者单方面就能满足，因此拦不住任何东西；而它一旦被引用（当时已扩散到五处）就变成事实上的合同，比标准活得更久。本地判据不是不能有，但必须写明谁的决定、在哪篇 note。

**用门禁禁止 note 正文里的数字**——否决。判据本身是对的（会随一次重跑失效的东西都不是 note），但它只能靠正则逼近中文散文：`Day-0 行为` 会被读成「0 行」，而 `1,000 行以内` 这种真正会腐烂的旧预算反而漏掉；更糟的是同句里出现任意一个路径就能静默通过。一个既会误报又能被一行无关链接绕过的门禁，只会训练出「加个路径让它闭嘴」。数字禁令留在判据侧——[`notes/README.md`](../../../notes/README.md) 的「本地层：写到哪儿（不是判据）」与 [`implemented/AGENTS.md`](../../../notes/implemented/AGENTS.md) 的「不属于这里的内容」，靠评审而不是红灯。

**关掉归档封条，只靠纪律**——否决。上游的 manifest 是唯一能发现「归档文件被悄悄改过」的机制；纪律在 900 篇规模上从未成立过，在 1 篇规模上也没理由假设它会成立。

## Consequences

语料从「11 篇自创骨架」变成「11 篇统一骨架 + 一道会红的门禁」。正文没有变短——每篇都补上了原本缺失的 `## Alternatives considered`，负知识也从散落的括号里升成了独立小节；真正的减法是**过期的**东西：提交 SHA、套件数、截图路径、盲审裁决、切片编号全部回 `_backlog` 收口卡与 `docs/testing.md`。`docs/` 下那份决定索引消失后，一个决定只有一个家，`grep` 一次就能确认某条约束的权威在哪。

代价是每个 future note 都必须有真实的 `## Alternatives considered`——写不出备选，通常意味着这个决定还不该被记成 note；class 归属偶尔需要判断（`architecture` vs `feature`、`feature` vs `process`），判错会被门禁之外的评审纠正，而不是门禁。归档 note 的出链不再可用，这是冻结换来的代价。

## Deferred

上游还有一条本仓没有采纳的文档纪律：**一个自然段一行**（`verify-md-wrap`），让 diff 干净、编辑不必重排。它需要一次全仓文档改写才能配上机械校验，单改 `notes/` 会变成半采纳；等下一次文档层整理时一起做。

## Testing

门禁 16 的四块（tree / format / body / archive）各配负例，住在 [`tests/checks/v2-gates.test.mjs`](../../../tests/checks/v2-gates.test.mjs)：未知 class 目录、深度错误、`INDEX.md`、缺 `## Alternatives considered`、`implemented/` 里的 `## Proposal`、错误的 `Status:` 文法、`.zh.md`、正文死路径、指向 `_backlog/` 与冻结层的链接、缺少 `Archived:` 行、篡改已封存文件、未封存的新归档文件。封条本身由 `pnpm verify-notes-archive` 的 `--write` 路径追加、只读路径复核。后续纯二层挂链、三步找法、负知识吐出与复活核销演进见 [ADR 脉络与 DSH-Native SSOT 闭环](2026-12-04-adr-lineage-dsh-native-ssot.md)。
