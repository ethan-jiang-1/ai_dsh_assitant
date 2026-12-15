---
topic: DREAM 机制（定时/空闲整理 memory 与 skill）的一手来源调研
intent: 回答「DREAM 是什么、有哪些真实实现、怎么触发、整理什么、怎么防漂移/纠错/回滚、值不值得为私人助理借鉴」
---

# DREAM 机制（定时 / 空闲整理 memory 与 skill）一手来源调研

> 调研日期：2026-12-15 ｜ 方法：web_search 找源 + web_fetch 读一手页面
> 结论先行：**「DREAM / dreaming」不是一个具体机制，而是一个被跨厂商复用的隐喻（睡眠期记忆巩固 / 离线重组织）。**
> 至少 5 个互不相同的真实系统共用这个名字，它们共享同一个概念骨架，但触发方式、整理对象、合入与守卫各不相同。
> 值得借鉴的是**部件组合**（触发 / 输入 / 整理动作 / 输出合入 / 守卫 / 观测），而不是某个单一产品实现。

## 0. 口径与证据等级

本材料对每条事实标注证据强度，避免把二手转述当一手：

| 标号 | 含义 |
|---|---|
| **[一手·已读全文]** | 我 fetch 到官方页面并读到该段落原文 |
| **[一手·仅标题/元数据]** | 官方页面可访问但正文被客户端渲染挡住（如 OpenAI 博客），只拿到标题、日期、副标题 |
| **[二手]** | 非官方转述 / 第三方核验 / 社区逆向，注明转述对象 |
| **[存疑 / 未能证实]** | 只有二手或互相矛盾，未找到一手确认 |

一条重要的教训先写在前面：OpenAI 官方博客 `openai.com/index/chatgpt-memory-dreaming/` 正文是以客户端渲染的，四种语言路径（`/index/`、`/zh-Hans-CN/`、`/zh-Hant/`、`/nl-NL/`）与 `.md` 变体都只返回标题 + 日期 + 副标题。因此**本材料中该博客的正文措辞一律不冒充「已读全文」**，能引的一手替代是 OpenAI 的 Help Center 与 ChatGPT release notes（两者都可读全文）。

---

## 1. OpenAI ChatGPT 的 Dreaming（Dreaming V3）

### 1.1 官方原始来源

- 官方公告页：<https://openai.com/index/chatgpt-memory-dreaming/>（2026-06-04，标题 *Dreaming: Better memory for a more helpful ChatGPT*，副标题 *Improving memory synthesis in ChatGPT to optimize for freshness, continuity and relevance*）**[一手·仅标题/元数据]**
  - 中文版同名页 <https://openai.com/zh-Hans-CN/index/chatgpt-memory-dreaming/>
  - 繁体版 <https://openai.com/zh-Hant/index/chatgpt-memory-dreaming/>
  - 以上三个路径与 `.md` 变体的正文都未能在 fetch 中拿到，仅得标题 / 日期 / 副标题。
- 官方 ChatGPT 发布说明（release notes）同日条目有一手记忆更新描述，见下条 **[一手·已读全文]**：
  - <https://help.openai.com/en/articles/6825453-chatgpt-release-notes>。其中 **June 4, 2026** 条目原文（经 search 摘要与页面摘录两处交叉所见）：*"We've upgraded memory so ChatGPT can better keep your context up to date … This makes memory more useful by reducing stale or contradictory saved memories … Memories are now updated automatically … If you prefer to revert to the legacy saved memories system, go to Settings > Memory > Saved memories. This update is rolling out to Plus and Pro users in the US today."*
  - 注：我 fetch 到的 release notes 全文长页在截断范围内未包含 6 月条目全文，上述英文句来自 search 结果中该页 July/June 条目的带锚点摘录；结论（自动更新、可回退 legacy Saved memories、当日面向美国 Plus/Pro）与 Help Center 口径一致。
- 官方 Help Center「记忆」文章 <https://help.openai.com/zh-hans-cn/articles/8590148-memory-in-chatgpt> **[一手·已读全文]**，英文页 <https://help.openai.com/en/articles/8590148-memory-in-chatgpt>。该页给出的是**用户可见契约**而非内部机制，要点逐条见 §1.3。

### 1.2 OpenAI 怎么定义 dreaming

官方 Help Center 与 release notes 都没有把「dreaming」当作术语解释；**术语的官方定义在博客里，而博客正文我抓不到**。能从可读的一手页面上确定的只有行为面：

- 记忆不再是一份需要用户口令写入的「已保存记忆」清单，而是**由 ChatGPT 自动维护、持续更新的上下文记忆**；用户可回退到旧版 Saved memories（Settings > Memory > Saved memories）**[一手·已读全文·Help Center + release notes]**
- 官方 Help Center 称其为「改进版记忆」（improved memory），并明确：*「与明确保存的记忆不同，随着 ChatGPT 更新最值得记住的信息，从聊天记录中提取的信息可能发生变化」* **[一手·已读全文]**
- 「记忆摘要」（Memory summary）是面向用户的展示层，**并明说它不是全量**：*「记忆摘要是否包含 ChatGPT 记住的所有信息？否。摘要仅提供概览，可能会省略相关性较低、不适合纳入摘要，或来自未单独显示来源的详细信息。」* **[一手·已读全文]**

关于「dreaming」名称的官方原话，能引用的只是二手转述；例如社区引用的那句话「recent improvements reduced the compute required to serve dreaming to Free users by approximately 5x」被多方转述（如 <https://www.implicator.ai/openai-will-expand-chatgpt-memory-to-free-users-after-5x-compute-cut/>、<https://theroboticsmedia.com/article/openai-chatgpt-dreaming-v3-memory-free-users-5x-compute-june-2026>）。**这句话的博客原文我未能直接读到 → 标注为 [二手]，不作为一手证据。**

### 1.3 用户可见的契约（Help Center 原文要点，一手）

以下全部来自 <https://help.openai.com/zh-hans-cn/articles/8590148-memory-in-chatgpt> 的原文：

- 记忆来源包括：过往聊天、已保存的记忆、自定义指令、资料库/资料空间文件、Gmail 等已连接应用。**[一手·已读全文]**
- 「引用聊天记录」开关：关闭后，从以往聊天中记住的信息**将安排在 30 天内从 OpenAI 系统中删除**；关闭不代表删除已保存的记忆。**[一手·已读全文]**
- 「已保存的记忆」与聊天记录分开存储：删除原始聊天不会自动删除单独保存的记忆。**[一手·已读全文]**
- 删除是**多点同步**：要彻底移除某项信息，得删「已保存记忆 + 普通/已归档聊天 + 资料库文件 + 已连接应用」，因为 *「仅删除聊天不一定会删除根据该聊天单独创建并保存的记忆」*。**[一手·已读全文]**
- 「不再提及此信息」≠ 删除：只减少未来引用，*「不会删除原始来源」*。**[一手·已读全文]**
- 「删除并关闭记忆」：删除摘要中显示的记忆并关掉记忆，但**不删过往聊天**；重开后可能根据仍留存的聊天重新生成记忆。**[一手·已读全文]**
- 已保存记忆的控制项（按套餐/平台）可能含：搜索、排序、自动确定优先级、**版本历史记录**。**[一手·已读全文]**
- 受监管工作空间（ChatGPT Healthcare / 启用受监管工作空间的 Enterprise）里「改进版记忆」默认关闭、且不在 BAA 保障范围；成员可用「仅限项目的记忆」把记忆上下文限制在单个项目内。**[一手·已读全文]**
- 临时聊天不会创建或更新记忆；锁定聊天在锁定期间的新消息不用于个性化常规聊天。**[一手·已读全文]**

### 1.4 网上流传的指标（41.5%→82.8% 等）——[二手]，未能一手证实

流传的一组「Dreaming V3 评估指标」（fact retrieval 41.5%→82.8%、preference 31.4%→71.3%、freshness 52.2%→75.1%）在所有我读到的官方一手页面（Help Center、release notes）上**都没有出现**；它们只出现在对博客正文与图表数据的转述里，例如：

- <https://github.com/LH8PPL/core-memory-kit/blob/main/docs/research/2026-07-20-chatgpt-new-memory-under-the-hood.md>（转述博客）
- <https://m.thepaper.cn/newsDetail_forward_33321190>（智东西/澎湃，给出 82.8% / 71.3% / 75.1%）
- <https://36kr.com/p/3843752341309696>（爱范儿，转述记忆摘要机制）

**判定：这三组数字需要以官方博客图表数据为最终凭据；在本次调研未能直接读到博客正文的前提下，标记为 [二手 / 待一手复核]。** 可作为方向参考，**不宜写进本仓的判据文档当权威数字**。

### 1.5 ChatGPT 的 dreaming 有哪些「机制学」可借鉴（从可读一手页面能确证的）

1. **双层结构：自动维护的合成态 + 保留可回退的 legacy 清单**（Settings > Memory > Saved memories）**[一手]**。
2. **展示层 ≠ 存储层**，且官方明说摘要会省略——用户纠错入口（文本框更正、高亮更正、不再提及）作用在展示面上。**[一手]**
3. **删除作用域是「按来源多点同步」而非单一删除键**；这既是一手事实，也是**失败模式**（见 §6）。**[一手]**
4. **开关语义与存储脱钩**：关记忆不删聊天，重开会按历史重新生成——即「记忆是可重建的派生物」。**[一手]**

---

## 2. Anthropic《The components of agent memory》

一手来源：<https://www.anthropic.com/research/components-of-agent-memory>（2026-11-06，作者 Lance Martin）**[一手·已读全文]**。

### 2.1 记忆四层（原文措辞）

原文定义：*"By 'agent memory,' we mean knowledge that Claude gains from experience—including interactions with users and tasks it's been assigned—and that it retains between sessions, saved as context it can read later."* 并明确**排除三类**：权重更新（changes to weights）、in-context learning（单次会话内学习）、compaction（用摘要替换旧轮次）。

图 1 描述（原文 alt 文本）自下而上四层：

| 层 | 原文表述 | 性质 |
|---|---|---|
| transcripts | *a searchable event log* | 可搜索事件日志 |
| memory notes | *memory notes written by Claude* | Claude 自己写的笔记 |
| memory representations | *such as wikis* | 由笔记长出的结构（wiki 等） |
| injected context | *loaded into every session* | 每个会话都加载的注入层 |

### 2.2 「sleep-time compute / dreaming」的原文出处句

原文逐字：*"Researchers at Letta and UC Berkeley proposed sleep-time compute as a way for models to use idle time between interactions to reorganize their existing context. The same idea can help agents organize their memory by reflecting on logs to fix mistakes or produce new notes and representations. This process is often called dreaming (Figure 1)."*

- 该句的 sleep-time compute 链接指向 <https://arxiv.org/abs/2504.13171>（即 Letta/UC Berkeley 论文，本材料 §4）。
- 「dreaming」一词在原文里还链接到两处：`platform.claude.com/docs/en/managed-agents/dreams`（Anthropic 的 Dreams API 文档）与 Google Research 的 "The Sleep Framework" 博客。
- 图 1 的 alt 文本给出一张**结构图**：一个标着 "Dreaming" 的方框，箭头从 transcripts 向上指向每一层，并在上层相邻层之间**双向**连接。这是「dreaming 不只往上写，还能在上层之间双向搬」的一手图示依据。**[一手·已读全文]**

### 2.3 后台整理做的五件事（原文小节标题，逐条对应）

原文以小节标题列出 dreaming 的能力，共五条（对应任务问题里的「五件事」）：

| # | 原文小节标题 | 原文概括 |
|---|---|---|
| 1 | *Dreaming can correct memory* | dreaming 让 Claude 把笔记**对照原始 transcript** 检验（"test its notes against the original transcripts"），发现写错就重写 |
| 2 | *Dreaming can build new memory representations* | 构建 wiki 类表征（互链页面），提供可检索的「地图」 |
| 3 | *Dreaming can promote notes up the memory hierarchy* | 把笔记上浮到注入层（下节 §2.4） |
| 4 | *Dreaming can focus memory on a specific goal* | 让记忆围绕特定目标生长（举例 Claude Duet） |
| 5 | *Dreaming can fill in gaps a session leaves behind* | 跨会话找共同模式/共性错误；补上一趟会话遗留的断链（例：9 个指向不存在页面的链接被改指到既有页面） |

### 2.4 关键实验数字（原文，一手）

- **Pokémon Red 纠错**：Claude 把 PokéCenter 位置记错，写「Mt Moon DONE」；跑 dreaming 后对照 transcript 抓到错误并改写，结果「直接回到山洞、最终抵达 Cerulean City」；不纠错的 run 三次掉回原路、最终没越过山。**[一手·已读全文]**
- **wiki 表征的增益**：Stainless 内部文档语料 ~350,000 文件 / ~4.2 亿 token、25 题评测；dreaming 从 2 个会话扩到 128 个会话，wiki-only 得分 13% → 48%；wiki+search 从 54% → 61%，纯 search 无 wiki 为 53%。**[一手·已读全文]**
- **反例（wiki 过胖）**：某任务里 wiki 长到比原始语料还大（10 文档 / 115 KB → wiki 68 页 / 255 链接 / 203 KB = 语料的 1.77 倍），原文用博尔赫斯《On Exactitude in Science》讽刺「地图与帝国一样大、什么都没抽象出来」。**[一手·已读全文]**
- **写入冲突**：4 个 agent 同时写同一页 `provisions.md`，**有一方的保存抹掉了另一方的行**，57 条评分事实只剩 41 条（72%）；改成「每个合同一页、每页单写手、逐字引用条款」后 57/57。这是**共享页面并发覆盖**的一手失败案例。**[一手·已读全文]**
- **注入层必须保持小**：原文引 Claude Code 文档警告 *longer instruction files reduce adherence*，并说 Claude Code 的 auto memory 只加载 `MEMORY.md` 的**前 200 行或 25 KB**，这个头「作为索引」。**[一手·已读全文]**

### 2.5 原文自己的开放问题（作者亲述的边界）

- **何时创建记忆**：会话内写（capture at source）即时但对主任务分心；dreaming 能把创建推到后台，*but any outputs from dreaming may not be immediately accessible to Claude*。**[一手·已读全文]**
- **如何保持可靠最新**：*it requires compute. Directing Claude to continuously check all its memories might not be practical*，建议聚焦「易变信息」或按**记忆访问频率**调 dreaming 节奏。**「按访问频率调 cadence」是原文给出的正面建议。** **[一手·已读全文]**
- **表征维护成本**：*Claude needs to use compute to maintain memory representations and make sure they don't accumulate errors or hallucinations*。**[一手·已读全文]**
- 结尾：*Dreaming gives Claude an opportunity to look backward and use compute to organize its memory, correct mistakes, and maintain representations that allow future sessions to access memory more readily.*

### 2.6 文中提到的「Letta and UC Berkeley 的 sleep-time compute」论文定位

- 已定位：<https://arxiv.org/abs/2504.13171>（**arXiv:2504.13171**，v1 2025-04-17，*Sleep-time Compute: Beyond Inference Scaling at Test-time*，作者 Kevin Lin, Charlie Snell, Yu Wang, Charles Packer, Sarah Wooders, Ion Stoica, Joseph E. Gonzalez；代码 <https://github.com/letta-ai/sleep-time-compute>）。**[一手·已读全文]**
- 详见 §4；这同时回答了任务里「尝试定位论文」的诉求。

---

## 3. 火山方舟（Volcengine Ark）Dream 产品文档

一手来源：
- 中文主档 <https://docs.volcengine.com/docs/ark/dream-overview?lang=zh> **[一手·已读全文（截断至示例中段）]**
- 控制台档 <https://console.volcengine.com/ark/region:cn-beijing/docs/dream-overview> **[一手·已读全文，含 Markdown 源]**
- 英文对照 <https://docs.byteplus.com/en/docs/ModelArk/dream-overview> **[一手·可读]**

### 3.1 一句话定位（原文）

*「当 Agent 在多个 Session 中积累了重复、过期或相互冲突的记忆时，逐条人工整理会越来越慢，也容易遗漏历史任务中的稳定规律。Dream 可以按照指定规则整理已有记忆和相关 Session，在后台生成一份独立的新 Memory Store，供后续任务复用。」* **[一手·已读全文]**

### 3.2 输入 / 输出（原文表格如实转录）

| 概念 | 原文定义 |
|---|---|
| 输入 Memory Store | 提供整理前的长期记忆。只从历史对话冷启动时，可以使用**空 Store** |
| 历史 Session | 提供本次整理的对话素材。每个 Dream 需要选择 **1～100 个**相关 Session |
| Instructions | 定义**保留范围、隐私剥离、冲突处理和输出结构** |
| Dream | 在后台执行记忆**筛选、合并、去重和归档** |
| 输出 Memory Store | 保存整理结果，**与输入 Memory Store 相互独立** |

**[一手·已读全文]**

### 3.3 四个使用场景（原文）

| 场景 | 何时使用 | 价值 |
|---|---|---|
| 定期整理 | Store 已积累重复、过期或冲突内容 | 减少噪声，保留稳定结论 |
| 冷启动记忆库 | 还没长期记忆，但有可复用历史 Session | 把历史对话转成第一份记忆库 |
| 提炼特定主题 | 主 Store 多主题，需为特定任务备专用记忆 | 隔离相关知识 |
| 跨用户沉淀 | 多用户重复遇到相似问题 | 剥离身份后沉淀为团队可复用模式 |

**[一手·已读全文]**

### 3.4 「哪些任务不适合用 Dream」（原文逐字）

> **以下任务不适合使用 Dream：**
> - **修改单条 Memory 的局部内容：直接调用 Memory 更新接口。**
> - **在 Session 运行过程中立即记录新信息：创建 Session 时以 `read_write` 挂载 Memory Store，并在系统提示词或任务指令中明确要求 Agent 写入需要长期保留的信息。**

**[一手·已读全文]** —— 这正是任务点名要的条目，原文明确把「单条改」与「即时写」划出 Dream 的适用范围。

### 3.5 机制（原文流程图说明）

流程图 alt 文本（原文）：*「Dream 记忆整理流程：准备 Memory Store、历史 Session 和 Instructions，Dream 在后台整理记忆并输出新的 Memory Store。**验收通过后挂载到新 Session，未通过时删除输出。**」* **[一手·已读全文]**

步骤结论：**输出与输入独立 → 人工验收 → 通过才挂载 / 不通过就删输出**。这是「产出物不落原存储、保留审后可弃」的一手设计。

补充一手线索（同文档体系）：创建 Session 时用 `access`（如 `read_write`）决定 Agent 能做什么；单条 Memory 上限 **100 KiB（约 25K tokens）**（来自 <https://docs.volcengine.com/docs/ark/persistent-memory?lang=zh>）。**[一手·已读全文]**

---

## 4. Letta / UC Berkeley：Sleep-time Compute

### 4.1 论文（一手）

<https://arxiv.org/abs/2504.13171>，v1 2025-04-17 **[一手·已读全文]**

核心形式化（摘要 + §3 原文）：

- 常规测试时：`T_B(q, c) → a`（查询 + 上下文 → 答案）
- **sleep-time**：`S(c) → c'`，模型在**没有 query 时**对已有上下文 c 做推理，重写成一个更利于未来查询的新上下文 c'；之后用更小预算 `T_b(q, c') → a`（`b << B`）
- 论文关键词：*"where inference is done between interactions with the model while it would otherwise be idle"*；把结果描述为 **"representation learning over tokens"**（§7）

量化结果（摘要原文）：

| 结果 | 数字 |
|---|---|
| 同等准确率所需测试时算力 | **~5× 减少**（Stateful GSM-Symbolic 与 Stateful AIME） |
| 放大 sleep-time 后的准确率增益 | **+13%**（GSM-Symbolic）/ **+18%**（AIME） |
| 跨多 query 摊销（Multi-Query GSM-Symbolic） | 每 query 平均成本 **2.5× 下降** |
| 何时最有效 | *the predictability of the user query* 与 efficacy 强相关；查询越能从上下文预测，收益越大 |

**[一手·已读全文]**

论文自己的限制（§7）：真实场景是「多轮交互 + 上下文持续修改 + 空闲时长差异极大（用户打字间隙到数天不活动）」，现有实验把交互简化成 sleep-time/test-time 两相。

### 4.2 Letta 官方产品文档（一手）

<https://docs.letta.com/configuration/memory>（页面标题 *Memory & dreaming*）**[一手·已读全文]**

- 记忆是 **MemFS**：git-backed 的记忆文件系统，agent 可检视、可编辑；跨会话共享。
- **Dreaming** 小节原文：*"Dreaming uses background subagents to review recent conversations, consolidate useful lessons, and update memory without interrupting your active work."*
- **触发模型（原文）**：*"Choose when it runs: **after a set number of completed agent steps** or **when the context window is compacted**."* —— 注意：**不是 cron**，而是「步数阈值 / 压缩事件」。
- 配置入口：CLI `/sleeptime`，或 App 的 Dream settings。
- 守卫选项（原文）：*"Select **Agent reviews before applying** to have your agent review and revise proposed memory updates in a second background conversation. This uses more model tokens and does not ask you for approval."* —— 是「第二后台会话复审」，**不要求人工批准**。
- `/remember`：显式教学 + 落在正确位置并 commit 到 MemFS；`/doctor`：审计放置 / 重复 / 系统提示 token 用量。
- 大整理（*Reorganize memory*）原文：*"the memory workflow **backs up the current repository** before splitting large files, merging duplicates, or restructuring the hierarchy."* —— **备份在拆分/合并前**。

### 4.3 Letta 博客（一手，但本次 fetch 403）

<https://www.letta.com/blog/sleep-time-compute>（2025-04-21，标题 *Sleep-time Compute*，副标题 *From test-time scaling to sleep-time scaling*）**[一手·未能读全文，站点返回 403 Cloudflare]**。内容要点与论文一致，引用以论文为准。

---

## 5. 名字重叠 ≠ 同一机制：一张对照表

把上面所有「DREAM」按**触发 / 整理对象 / 合入 / 守卫**拆开，差异一眼可见：

| 系统 | 触发 | 输入 | 整理对象 | 输出 / 合入 | 守卫 |
|---|---|---|---|---|---|
| **OpenAI ChatGPT dreaming**（Dreaming V3） | 后台自动、持续；无可公开的定时/事件阈值 | 过往聊天、已保存记忆、指令、文件、连接应用 | 用户记忆摘要（综合态） | 直接更新「改进版记忆」；**可回退 legacy Saved memories** | 用户可更正/不再提及/删除并关记忆；**无单条细粒度入口**（删除靠多来源同步） |
| **Anthropic Managed Agents Dreams API** | **由调用方决定何时跑**（异步 job，含 beta 头 `dreaming-2026-04-21`） | 1 个 memory store + **1～100 个** sessions | 去重、过时/矛盾条目替换、发现新 insight | **默认写新 store，不改输入**；`output_behavior=update_existing` 才回写 | 输入永不被改，可审输出再丢弃 |
| **Anthropic 文章 dreaming（研究层）** | 后台、可调 cadence（建议按访问频率） | transcripts + notes + wikis | 纠错 / 建 wiki / 上浮注入层 / 围绕目标塑形 / 补齐跨会话断链 | 写入四层结构 | 注入层需保持小（200 行 / 25 KB）；必须对照 transcript 纠错；**共享页并发写会互相覆盖** |
| **火山方舟 Dream** | 创建 Dream 异步任务（有人工选 Session 步骤） | 1 个 memory store（可空）+ 1～100 Session + Instructions | 筛选、合并、去重、归档；定义保留范围/隐私剥离/冲突处理/输出结构 | **生成独立新 Memory Store** | 人工验收：通过才挂载，不通过删输出 |
| **Letta dreaming** | **agent 步数阈值** 或 **上下文压缩事件**（非 cron） | 近期会话 + 现有 MemFS | consolidate lessons、重组层级 | 改 MemFS（git 版本可查） | 「Agent reviews before applying」；拆分/合并前**备份仓库**；`/doctor` 审计 |
| **OpenClaw `memory-core` dreaming** | **cron**（默认 `0 3 * * *`），另可 `/dreaming on\|off`、手动 promote | 短期召回状态 + 每日记忆文件 + 会话逐字稿 | 三阶段：浅眠 → REM → 深眠；只深眠写 `MEMORY.md` | 长期提升**只写 `MEMORY.md`**；另写 `DREAMS.md` 与阶段报告 | `minScore`/`minRecallCount`/`minUniqueQueries` 门槛 + 影子试验 report-only + 回填/回滚命令 |
| **Claude Code Auto Dream（/dream）** | **[二手]** 距上次 ≥24h 且新增 ≥5 会话 | 会话 + 记忆文件 | 去重、删过期、相对日期转绝对 | 改 `MEMORY.md` 与话题文件 | **[二手]** 保持 MEMORY.md ≤200 行；**未在官方文档出现** |
| **OS 级 skill（dream-distill / agent-dream 等）** | **[二手]** cron / heartbeat / 手动 | 会话记录、日记、MEMORY.md | 归类合并、清理陈旧 | 改 `MEMORY.md` | **[二手]** 备份、门禁、两阶段删除 |

来源：各节对应链接；OpenClaw 见 §6 下方的 <https://docs.openclaw.ai/zh-TW/concepts/dreaming.md>；Anthropic Dreams API 见 <https://platform.claude.com/docs/zh-CN/managed-agents/dreams>；Letta 见 <https://docs.letta.com/configuration/memory>。

---

## 6. 触发模型：cron 定时？空闲算力？事件？

综合一手来源，触发至少有 **4 种形态**，并非只有 cron：

1. **cron 定时**：OpenClaw `memory-core.dreaming.frequency` 默认 `0 3 * * *`（**一手**）。
2. **事件驱动**（步数 / 压缩）：Letta——「完成若干 agent 步」或「上下文窗口被压缩」时（**一手**）。
3. **调用方决定 / 人工选序**：Anthropic Dreams API（"You decide when it runs"）与火山方舟 Dream（每次自选 1～100 个 Session）（**一手**）。
4. **空闲算力（sleep-time）**：Letta 论文与 Anthropic 文中的「interactions 之间的 idle time」（**一手**）。

任务问题里问「空闲算力 vs 事件」，一手答案是：**两者都有，而且大厂商选事件与调用方控制居多，cron 主要出现在开源/CLI 生态**。Anthropic 文章给的一条**正面建议**是 *按记忆访问频率调 dreaming cadence*（**一手**）。

> **对「空闲算力」的一个反直觉注脚**：Claude Code 的 autoDream 即便被社区描述成「睡着时整理」，二手报道说的是「**下次打开 Claude Code 干活时**后台检查条件、另起子代理整理」——即「空闲」更多是**概念**，真实触发是「下一次会话启动时的条件检查」。**[二手]**，来源见 §7.4 的卡兹克/网易转述与 SFEIR 文章。

---

## 7. OpenClaw / Claude Code 生态的「dream」skill（二手样本）

> 本节声明：均为**生态样本**，只作形态参考，**不当作权威定义**。

### 7.1 OpenClaw 官方 `memory-core` dreaming（一手，官方文档）

<https://docs.openclaw.ai/zh-TW/concepts/dreaming.md>（*梦 境整理*）**[一手·已读全文]**。这是「dream」在开源生态里最完整的一手规格，含：

- **默认停用**（"夢境整理為選用功能，預設停用"）。
- **写入分离**：`memory/.dreams/` 放机器状态（召回存储区、阶段信号、摄取检查点、锁）；`DREAMS.md`（或既有 `dreams.md`）放人类可读输出；可选阶段报告 `memory/dreaming/<phase>/YYYY-MM-DD.md`。**「長期提升仍只會寫入 `MEMORY.md`」**。
- **三阶段（浅眠 → REM → 深眠）**，只有深眠写 `MEMORY.md`：
  - 浅眠：读近期短期召回、每日记忆文件、**经遮蔽处理**的会话逐字稿；去重暂存；**绝不写 MEMORY.md**。
  - REM：反思主题；**绝不写 MEMORY.md**。
  - 深眠：加权评分 + 阈值（`minScore`、`minRecallCount`、`minUniqueQueries` **必须全部通过**）；写入前**从即时每日文件重新载入片段**以跳过过期/已删片段；附加到 `MEMORY.md`；写 Deep Sleep 摘要。
- **深眠排序 6 信号权重**（原文表）：相关度 0.30 / 频率 0.24 / 查询多样性 0.15 / 时效性 0.15 / 整合 0.10 / 概念丰富度 0.06。
- **影子试验（shadow trial）**：只用于报告，判定 helpful→`promote` 建议、neutral→`defer`、harmful→`reject`，**「這些動作都不會寫入 `MEMORY.md`」**、不自行提升（**report-only 合同**）。这是**「评审信号与写权限解耦」**的一手样本。
- **回填 / 回滚命令**：`memory rem-harness --grounded`、`memory rem-backfill`、`--stage-short-term`、`--rollback` / `--rollback-short-term`。
- **排程**：默认 `dreaming.frequency = 0 3 * * *`；`dreaming.model` 可选模型覆写，信任/允许清单失败**不静默降级**，保留在日志里清楚显示。

### 7.2 常见 OS/CLI 级 dream skill（二手，样本）

- **memory-dream（skillhub 收录）**：扫描最近 7 天每日记忆文件，提取新增事实/矛盾/重复主题，精准编辑更新 `MEMORY.md`；触发：cron（推荐凌晨 3 点）或 heartbeat 检测到记忆文件堆积（>20 文件或 >3000 行）。来源 <https://skillhub.360.com/skills/memory-dream>。**[二手]**
- **agent-dream（skillhub 收录）**：面向 OpenClaw；5-phase dream cycle、**two-pass deletion**、automatic backup、**change gates（>50% 阻断）**、gate check（24h + 5 sessions）。来源 <https://skillhub.360.com/skills/agent-dream>。**[二手]**
- **memory-dreaming（skillhub 收录）**：按 cron 周期读每日日志；**相对日期转绝对日期**、删被推翻/过期内容、更新 `MEMORY.md`、可选同步 Obsidian；6 小时门控。来源 <https://skillhub.360.com/skills/oryanmoshe/memory-dreaming>。**[二手]**
- **dream-skill（GitHub）**：6 阶段；Phase 0「入睡校准」查 memory 三层 + 骨架文件；`shasum` 作为**回滚锚**；SessionEnd hook 把会话 jsonl 提取到 `transcripts/`。来源 <https://github.com/xiaogege6697/dream-skill/blob/main/references/dream-phases.md>。**[二手]**

**生态共性（值得抄的部件）**：多阶段管线 + 只有最后一阶段获得写权限 + 阈值门控 + 备份/回滚锚 + **变更幅度门禁**（>50% 阻断）。这些是二手样本反复出现的模式，恰好与 Anthropic 一手文章里「共享页并发覆盖只剩 41/57」的失败案例互补。

### 7.3 与 Claude Code 官方文档的关系（关键一手事实）

- Claude Code 官方 memory 文档 <https://code.claude.com/docs/en/memory> 有 **auto memory**，明确 `MEMORY.md` 是索引（只加载**前 200 行或 25 KB，以先到者为准**），超限时写入仍成功但返回错误要求重写索引。**[一手·已读全文的摘录段落；我 fetch 的页面主体被截断，摘录取自 search 返回的该页段落]**
- 但该官方文档里**没有 Auto Dream / `/dream`**。第三方研究（2026-05-07 实测核对 code.claude.com/docs/en/memory、/glossary、/sub-agents、/skills、/commands、/best-practices、/claude-directory 与 CHANGELOG）确认 *"Tier-1 sources are silent on the in-CLI consolidation feature"*，并把 AutoDream 归为社区逆向（server-side feature flag `tengu_onyx_plover`）。来源 <https://github.com/nuncaeslupus/claude-arsenal/blob/7bd774139bc5e718630695a20f25c227c1efd62c/docs/research/claude-skill-system_v1.17.md>。**[二手]**
- 社区逆向源：<https://github.com/Piebald-AI/claude-code-system-prompts/blob/main/system-prompts/agent-prompt-dream-memory-consolidation.md>。**[二手]**

**结论**：Claude Code 的 `/dream` 是「社区发现 + 功能开关灰度」，**不是 Anthropic 公开文档承诺的功能**。把它当「Anthropic 官方机制」引用会错。

---

## 8. 整理对象：到底整理什么

按一手来源，dreaming 类机制的整理对象**不止记忆**，可分为 5 类（任务问的「技能/规则提炼」在样本里确实存在）：

1. **短期日志 → 长期记忆**：OpenClaw 深眠阶段（短期召回 → `MEMORY.md`）、OS 级 memory-dream（每日文件 → MEMORY.md）。**[一手 / 二手]**
2. **记忆笔记纠错**：Anthropic 文章（对照 transcript 检验笔记）。**[一手]**
3. **记忆表征 / 图谱重排**：Anthropic wiki（互链页面、合并重复、校验来源）；Letta MemFS 层级、火山方舟输出结构。**[一手]**
4. **技能 / 规则提炼**：火山方舟文档（含 *提炼特定主题* 场景），以及**阿里云 Tablestore 记忆整理（Dream）**有专门的 `taskType`：`memory`（ADD/UPDATE/DELETE/MERGE/NOOP）、**`skill`（EMIT_SKILL，从历史交互提取可复用技能，以事件产出、不写记忆库）**、**`profile`（EMIT_PROFILE，沉淀结构化用户画像）**；应用模式 `proposal`（默认，先生成提案）或按置信度自动应用。来源 <https://www.alibabacloud.com/help/zh/tablestore/memory-storage-service-sub-product-test/memory-consolidation-dream>。**[二手·厂商一手但非任务点名的方舟]**
   - 这条是**「整理对象含 skill 且 skill 不写进记忆库（另走事件）」**的明确一手实证，直接回答「技能是否被 dream 整理」。注意：来源是阿里云 Tablestore，不是方舟；方舟的 Dream 文档本身只描述记忆整理，**技能提炼未在方舟文档中出现**。
5. **注入层塑形**：Anthropic 文章（上浮笔记、按目标组织）；Claude Code auto memory 索引（200 行/25 KB）。**[一手]**

---

## 9. 失败模式与防漂移

一手来源直接给出的失败模式：

1. **错误笔记被反复调用（污染扩散）**：Anthropic 文中「Mt Moon DONE」错笔记导致后续多次掉回原路，最终放弃。**纠错手段**：dreaming 对照 transcript 重写。**[一手]**
2. **共享页并发覆盖**：4 个 agent 写同一 `provisions.md`，某方保存抹掉另一方，57→41 条。**解法**：一写手一页 + 逐字引用。**[一手]**
3. **表征膨胀（只增不减的 wiki）**：wiki 比语料大 1.77 倍，什么都抽象不出来。**[一手]**
4. **过度写入（什么都记）**：Sonnet 3.7 在 Pokémon 里写了 413 文件/977,930 字符、拿 1 徽章；Fable 5 只写 9 文件/43,406 字符、拿 4 徽章。**记忆的「信号密度」比数量重要**。**[一手]**
5. **规则写死反而变差**：Anthropic 实测「只记失败」规则让 Opus 5 记忆增益 −0.234、Opus 4.7 −0.150；*"giving them freedom to judge salience was more effective than setting fixed rules in advance"*。**[一手]**
6. **无单条删除入口 / 多点删除**：OpenAI Help Center 明说「不再提及」≠删除、删除要按来源多点同步、关闭记忆后重开可重建。**这正是任务担心的「无单条删除入口」在 ChatGPT 的现实形态**。**[一手]**
7. **共享账号混合画像**：ChatGPT 的「仅限项目的记忆」把记忆限制在项目内，是官方对「上下文串台」的一手缓解，但**账户级混合画像问题未被官方机制解决**（Help Center 没有按人多画像隔离的描述）。这条应标注 **[存疑 / 部分证实]**：只有间接线索，无一手正面论述。
8. **未分类的推断型记忆**：二手报道（<https://ai.zhiding.cn/2026/0609/3189962.shtml>）称 ChatGPT 会基于过时信息生成「从未发生的使用记录」——**二手，属媒体测试观察，未一手证实**。

防漂移 / 纠错 / 回滚的一手手段汇总：

| 手段 | 来源 | 强度 |
|---|---|---|
| 输入存储永不被改，输出可审可弃 | Anthropic Dreams API / 火山方舟 | **[一手]** |
| 备份（拆分/合并前） | Letta MemFS | **[一手]** |
| 版本历史 | OpenAI 已保存记忆（部分套餐）、Letta git | **[一手]** |
| 阈值门控（三阈值同时通过才提升） | OpenClaw 深眠 | **[一手]** |
| 影子试验只报告不写入 | OpenClaw report-only | **[一手]** |
| 变更幅度门禁（>50% 阻断） | agent-dream（生态） | **[二手]** |
| 两阶段删除 + 自动备份 | agent-dream / 部分 skill | **[二手]** |
| 回填/回滚命令 | OpenClaw `rem-backfill --rollback` | **[一手]** |
| 第二后台会话复审 | Letta *Agent reviews before applying* | **[一手]** |

---

## 10. 机制解剖：把 DREAM 拆成可组合部件

这是本材料最有复用价值的部分——**DREAM 不是单一机制，而是六个可独立取舍的部件**：

### A. 触发（Trigger）
- 形态：cron（OpenClaw `0 3 * * *`）/ 事件（Letta：步数阈值、context compaction）/ 调用方决定（Anthropic / 火山方舟）/ 下一次会话启动时条件检查（Claude Code autoDream，二手）。
- 可取：**阈值门控 ≥N 次会话 + 距上次 ≥T 时间** 是生态共识；Anthropic 另建议按**记忆访问频率**调节节奏。

### B. 输入（Input）
- 短期日志 / 逐字稿（transcript）/ 每日本地文件 / 现有笔记 / 现有记忆库（store）/ Instructions（规则）。
- 设计要点：**输入范围影响整理质量**——火山方舟明说「只选与本次目标相关的 Session，排除测试会话、无效对话与临时信息」；OpenClaw 摄取前**遮蔽敏感内容**。

### C. 整理动作（Consolidate）
- 五种动作：**筛选/合并/去重/归档**（火山方舟）、**纠正对照 transcript**（Anthropic）、**建表征（wiki）**（Anthropic）、**上浮/下沉**（Anthropic 晋升 + 下沉细节保留链接）、**按任务目标塑形**（Anthropic）、**跨会话补齐**（Anthropic）、**技能提炼**（Tablestore `skill` 类型）。

### D. 输出与合入（Output / Merge）
- 三种合入模型，越往后越激进：
  1. **只产出独立副本**：Anthropic Dreams API 默认、火山方舟输出 Store → 人工验收后再挂载。
  2. **写进记忆但保留副本证据**：OpenClaw（写 `MEMORY.md`，同时留 `DREAMS.md` 与阶段报告）；Letta（写 MemFS，git 版本可查）。
  3. **直接更新现有记忆**：ChatGPT 改进版记忆（可回退 legacy）、Letta `update_existing`。
- 原则：**先独立后合入**，把「写」与「采纳」拆成两步。

### E. 守卫（Guard）
- **写权限分级**：只在最后一阶段（深眠）获得写权限；浅眠/REM 绝不写长期记忆（OpenClaw）。
- **阈值硬门**：相关度、召回次数、查询多样性必须同时通过（OpenClaw）。
- **只报告不写入**：影子试验 report-only（OpenClaw）。
- **变更幅度门禁**：>50% 阻断（生态，二手）。
- **备份 / 版本 / 回滚**：Letta 备份、OpenClaw rollback 命令、git 版本。
- **第二会话复审**：Letta（不要求人工批准）。
- **输入不可变**：Anthropic Dreams API 的「input store is never modified」。

### F. 观测（Observability）
- `DREAMS.md` 人类可读梦境日志（OpenClaw，明说**日志不是提升来源**）；
- 阶段报告 `memory/dreaming/<phase>/YYYY-MM-DD.md`；
- Dreams UI 页签（启用状态、阶段状态、短期/提升计数、下次执行时间）；
- `/doctor` 审计（Letta）；记忆摘要 + 来源面板 + 「Why this memory?」（OpenAI，用户可见层）。

---

## 11. 对「私人助理」类长期运行系统的可借鉴点与不适用点

> 本仓语境：DSH 生态桌面幕僚团，持久记忆住 `MEMORY.md`、技能住 `SKILL.md`、数据目录 `<dshHome>/cabinet/`。
> 已读本仓相关契约：`docs/contracts/data-model.md` 记 `shared/MEMORY.md`（硬限 200 行 / 25 KB）、各席 `advisors/<seatId>/{SOUL.md, MEMORY.md, skills/, topics/}`；`docs/contracts/security.md` 记 `remember_preference` 按污点分轨、污点轮入 `shared/memory-proposals.json` 轻确认队列「绝不静默改写」；`docs/contracts/presets.md` 记注入热记忆头上限 14,000 chars。

### 可借鉴（与我们已有设计互相印证）

1. **注入层必须小 + 索引化**：Anthropic 一手与 Claude Code 一手都指向「注入层只放索引，细节下沉」。本仓 `presets.md` 的 14,000 chars 上限、`data-model.md` 的 200 行/25 KB 硬限与这条**形态一致**——维持，不要因为引入整理机制就扩注入层。
2. **输出独立、审后可弃**：Anthropic Dreams API 与火山方舟的「输入永不被改 / 输出独立 store / 不通过删输出」的模型，对应本仓已有的 `shared/memory-proposals.json` 轻确认队列——**已有雏形，值得按「输入不可变 + 输出可弃」再显式化**。
3. **写权限分级**：只有最后一阶段获得长期写权限、前置阶段只暂存（OpenClaw）——对我们「整理提案 → 轻确认 → 采纳」的提案队列是直接可用的管线分层。
4. **只报告不写入的影子试验**：把「评估信号」与「写权限」解耦，正好契合本仓「草案 / 待审」的现有气质。
5. **按访问频率调 cadence**：Anthropic 原文的正面建议，可用于本仓 `topics/` 或记忆热度的整理节奏。
6. **相对日期转绝对日期**：多家生态样本都做（memory-dreaming 二手，Claude Code auto memory 一手）——是廉价、确定性的防漂移手段，独立于模型判断。
7. **变更幅度门禁 + 备份/回滚锚**：生态普遍；本仓已有「硬守护只读防篡改」（`checkHardGuardSync` 保护 `MEMORY.md`/`SOUL.md`），但**缺「整理动作的幅度门禁与回滚锚」**，这一块是真正的增量候选。

### 不适用 / 需警惕

1. **不要用 cron 无脑跑**：一手来源里大厂靠「事件 + 调用方控制」更多；无脑 cron 在私人助理上最可能产生「空转的整理 / 记忆膨胀」。cron 只应作为兜底。
2. **不要复制「只记失败」这类硬规则**：Anthropic 一手实测会**削弱记忆增益**（Opus 5 −0.234）。规则应是**宽目标 + 让模型判断显著性**，而不是清单式硬规则。
3. **不要用「共享单一 MEMORY.md 让多席并发写」**：Anthropic 的 4 agent 写同一页只剩 41/57 条是一手反例；本仓 `shared/MEMORY.md` 是共享面，若未来引入整理/写入并发，必须**单写手或提案队列**，不能允许多席直写。
4. **不要指望「摘要即全量」**：OpenAI Help Center 一手明说记忆摘要会省略。设计人机界面时，纠错入口不能只做在摘要层；本仓提案队列的可读性要保证。
5. **「技能」不要和记忆混在一个 store**：Tablestore 的 `skill` 类型（EMIT_SKILL）**不写记忆库、以独立事件产出**；方舟方舟文档本身不把 skill 混进 memory store。对应本仓应保持 `skills/`（`SKILL.md`）与 `MEMORY.md` 存储分离、整理路径分离。
6. **不引入「第二后台会话复审且不问人」的默认行为**：Letta 的复审会耗更多 token 且**不要求批准**；对本仓「绝不静默改写」的 security 合同，复审只能作为生成提案的一环，**不能当最终决策**。
7. **别把 Claude Code 的 `/dream` 当官方能力引用**：一手文档沉默、社区逆向（见 §7.3）。若要引用，写「社区发现」并注明 unconfirmed。
8. **「无单条删除入口」是真实痛点，但要多点同步**：ChatGPT 一手表明删除要按来源清理；本仓若做整理，**每条记忆需有来源/来源引用**（对应位于 `topics/` 与 sessions），否则删不干净。

---

## 12. 结论（可写进本仓判据的短句）

1. **DREAM = 睡眠期记忆巩固的隐喻**，至少 5 个系统（OpenAI / Anthropic / 火山方舟 / Letta / OpenClaw）用了同一个名字，**不是同一机制**。
2. **触发是多样的**：cron（OpenClaw）、事件（Letta 步数/压缩）、调用方控制（Anthropic/方舟）、会话启动时条件检查（Claude Code，二手）；**「空闲算力」是大厂叙事，cron 是开源生态实现**。
3. **整理对象**覆盖：短期日志→长期记忆、笔记纠错、wiki 表征、跨会话修补、**技能/画像提炼（Tablestore `taskType=skill/profile`）**，以及注入层塑形。
4. **防漂移的共识**：输入不可变 / 输出可弃、写权限分级、阈值门控、影子试验只报告、备份与回滚、单写手防并发覆盖、按访问频率调节节奏；**反共识的是硬规则（只记失败会掉分）**。
5. **对私人助理可借的是部件清单（§10 A–F），不是任何单一实现**；不适用点集中在「cron 无脑跑」「硬规则」「共享面并发写」「技能与记忆混 store」「静默复审」。

---

## 13. 来源清单（按本材料出现顺序，全部可点击）

**OpenAI**
- <https://openai.com/index/chatgpt-memory-dreaming/>（官方公告，正文未读到）
- <https://openai.com/zh-Hans-CN/index/chatgpt-memory-dreaming/>
- <https://openai.com/zh-Hant/index/chatgpt-memory-dreaming/>
- <https://help.openai.com/zh-hans-cn/articles/8590148-memory-in-chatgpt>（记忆 Help Center，一手全文）
- <https://help.openai.com/en/articles/6825453-chatgpt-release-notes>（release notes）
- 二手指标转述：<https://m.thepaper.cn/newsDetail_forward_33321190>、<https://36kr.com/p/3843752341309696>、<https://github.com/LH8PPL/core-memory-kit/blob/main/docs/research/2026-07-20-chatgpt-new-memory-under-the-hood.md>

**Anthropic / Claude**
- <https://www.anthropic.com/research/components-of-agent-memory>（一手全文）
- <https://platform.claude.com/docs/zh-CN/managed-agents/dreams>（Dreams 文档）
- <https://platform.claude.com/docs/en/api/beta/dreams>（Dreams API 参考）
- <https://platform.claude.com/cookbook/managed-agents-cma-dreaming-with-a-dynamic-workflow>（cookbook）
- <https://code.claude.com/docs/en/memory>（Claude Code 记忆文档）
- 社区逆向 AutoDream：<https://github.com/Piebald-AI/claude-code-system-prompts/blob/main/system-prompts/agent-prompt-dream-memory-consolidation.md>、<https://github.com/nuncaeslupus/claude-arsenal/blob/7bd774139bc5e718630695a20f25c227c1efd62c/docs/research/claude-skill-system_v1.17.md>
- 二手分析：<https://institute.sfeir.com/en/articles/claude-code-dream-auto-dream-memory-consolidation/>

**火山方舟 / 阿里云**
- <https://docs.volcengine.com/docs/ark/dream-overview?lang=zh>（方舟 Dream，一手）
- <https://console.volcengine.com/ark/region:cn-beijing/docs/dream-overview>（控制台版，一手）
- <https://docs.byteplus.com/en/docs/ModelArk/dream-overview>（英文版）
- <https://docs.volcengine.com/docs/ark/persistent-memory?lang=zh>（Memory Store 持久化记忆）
- <https://www.alibabacloud.com/help/zh/tablestore/memory-storage-service-sub-product-test/memory-consolidation-dream>（阿里云 Tablestore 记忆整理 Dream，含 skill/profile taskType）

**Letta / UC Berkeley**
- <https://arxiv.org/abs/2504.13171>（论文，一手全文）
- <https://github.com/letta-ai/sleep-time-compute>（论文代码）
- <https://www.letta.com/blog/sleep-time-compute>（博客，本次 403）
- <https://docs.letta.com/configuration/memory>（Letta Memory & dreaming 文档，一手全文）

**OpenClaw**
- <https://docs.openclaw.ai/zh-TW/concepts/dreaming.md>（memory-core dreaming 官方文档，一手全文）

**生态 skill 样本（二手）**
- <https://skillhub.360.com/skills/memory-dream>
- <https://skillhub.360.com/skills/agent-dream>
- <https://skillhub.360.com/skills/oryanmoshe/memory-dreaming>
- <https://github.com/xiaogege6697/dream-skill/blob/main/references/dream-phases.md>

**本仓（仅用于 §11 对照，未改动）**
- `docs/contracts/data-model.md`、`docs/contracts/security.md`、`docs/contracts/presets.md`
- `_backlog/research/261215-dream-memory-and-skill-consolidation/README.md`（立题）

---

## 14. 没能证实的点（诚实清单）

以下在本次调研中**未拿到一手确认**，引用时须标注为存疑：

1. **OpenAI 博客正文措辞**与「dreaming / Dreaming V3 / 41.5→82.8 等三组指标」——官方博客正文抓不到，指标只见二手。
2. **Anthropic Dreams API 的 1～100 sessions 上限**与 `output_behavior` 等细节来自 Docs/API 页，页面在 fetch 中被 redirect 到 anthropic.com 且只拿到搜索摘录；细节以 <https://platform.claude.com/docs/zh-CN/managed-agents/dreams> 页面正文为准（我读到的是搜索返回的页面摘要与另一份克隆文本，**未直接读到该页完整正文**）。标注 **[待一手复核]**。
3. **火山方舟 Dream 的异步任务时限（48 小时）与「不能挂载/读取/修改 while pending or running」**来自 byteplus 的 Create Dream API 页（见 §3 未列于清单的 <https://docs.byteplus.com/fr/docs/modelark/create-dream-api>，搜索摘要），**未一手读全文** → 标注 **[存疑 / 待复核]**。
4. **Claude Code AutoDream 的触发阈值（24h + 5 sessions）与四阶段** 是社区口径（SFEIR、卡兹克转述、cc-haha 文档），**官方文档沉默** → **[二手]**。
5. **Claude Code auto memory 的 200 行 / 25 KB 上限**来自官方文档页面段落（[一手摘录]），但本材料散见多个镜像；以 <https://code.claude.com/docs/en/memory> 为准。
6. **「共享账号混合画像」**：OpenAI 一手只提供「仅限项目的记忆」作为项目隔离，**没有对「同一账号多人画像混合」的正面机制论述** → **[存疑]**，不写进结论。
