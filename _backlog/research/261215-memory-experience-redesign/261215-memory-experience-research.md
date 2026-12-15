---
topic: 记忆体验重构与 DREAM 整合：历史审计、证据、方案比较与推荐设计
intent: 供用户与下一任 reviewer 评审「从文件账本到它记得的」：交代历史版本、当前现场、候选方案、推荐层级、DREAM 接入方式、开放决策与检查清单
---

# 记忆体验重构与 DREAM 整合：研究底稿

> 日期：2026-12-15
> 配套评审演示：[HTML 评审稿](./261215-memory-experience-presentation.html)
> 形式：研究底稿面向阅读与复核，HTML 面向快速理解与交互推敲；行动级验收与状态住 [记忆体验卡](../../issues/261215-memory-experience-redesign.md) 与 [DREAM 机制卡](../../issues/261215-dream-consolidation-mechanism.md)。

## 0. 结论先行

**记忆应从「文件账本/管理后台」变成「后台能力 + 一个可选的信任窗」。**

- 用户平时不用打开、清理或审阅记忆；后台微整理与 DREAM 维持记忆新鲜。
- 打开时先看到「它记得的」摘要：关于你、一起记得的事、幕僚各自记得的，以及**只列真正需要你决定的事**。
- 只有想改、想忘或查来源时才下钻：来源原话、谁能用、修改/忘掉与撤销都在详情。
- 左栏「记忆」是唯一全局入口；主理人会话顶栏的 `TA 记得的 / Memory & Rules` 与它重复，建议移除。
- DREAM 不单占页签：收进「它记得的 → 更多 → 整理记录」；只有决策项打扰，可选整理建议安静待在那里。建议允许 DREAM 自动做可证明无损的清理并留撤销记录，语义改动/删除/冲突/技能与知识变更仍然确认。

这些判断的用户锚点是用户 2026-12-15 的原话：

> 用户尽量别操心，这是最好的体验，因为你是智能体嘛。但万一他要操心的话，他也得有个挺好的套路、挺清晰的做法，不要给用户过大的负担，但还是有足够的能耐。

## 1. 研究问题与范围

本题目的是把「个人助理的记忆」作为一个完整体验来设计，而不是继续打磨某个控件。范围：

- 记忆入口与信息架构：全局入口、会话内入口、记忆与技能/资料/承诺/交付物的边界。
- 默认体验：哪些事情系统自动做、哪些事情才叫用户；如何避免「每轮整理都变成待办」。
- 查看与修理：摘要、分组、搜索、详情、来源、谁能用、修改/忘掉、撤销、原始文件高级路径。
- 对话里的记忆：明确「记住」的回执与撤销，「忘掉/改」的目标路径，「你记得我什么」的回答方式。
- DREAM 的用户面：机制仍是 [DREAM 机制卡](../../issues/261215-dream-consolidation-mechanism.md) 的后台流程，本题目研究它在记忆体验中的位置、优先级与打扰级别。

不在范围：

- 不重新设计 DREAM 的触发、账本、模型对账与隔离算法（DREAM 卡负责）。
- 不修改知识库入库、席位权限与工具切档规则。
- 不引入外置记忆服务、向量数据库、重型工作台或第三方包。
- 不处理事项、交付文档的完整归属重排（只指出它们不属于记忆首页）。

## 2. 方法与证据

### 2.1 输入

- 用户 2026-12-15 提供的当前 UI 截图（主理人会话的 `TA 记得的 / Memory & Rules` 视图）与需求文字。
- 当前源码：主理人会话侧视图、全局记忆抽屉、UI 原语、左栏徽标。
- 当前合同与决定：`docs/contracts/data-model.md`、`security.md`、`presets.md`、`product.md`；`notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md`、`2026-12-06-conversational-capability-growth.md`。
- 归档研究：V2/V3、V4、V5.5、V6 的 UI/UX 与能力增长研究；归档缺陷卡的收官清单。
- 归档问题卡：`_backlog/_archive/settled_issues/` 共 44 张收官卡（不含 README）及相关议题。
- DREAM 一手来源：OpenAI、Anthropic、Letta、火山方舟、OpenClaw 的公开文档与论文（详见 [DREAM 机制调研](../261215-dream-memory-and-skill-consolidation/261215-dream-mechanism-research.md)）。

### 2.2 方法限制

- 没有做用户访谈、可用性测试或行为埋点；本稿的「不操心」「负担」是设计判断，需由用户验收与真实使用验证。
- HTML 原型是设计沟通工具，不是最终视觉实现，也不代表所有真实数据状态都演示到了。
- DREAM 的模型行为、外部服务能力与真实 API 行为由 DREAM 卡及其一手来源调研负责；本稿只引用对体验与取舍有影响的部分。

## 3. 历史与现状审计

### 3.1 版本脉络

- **V1（已否决）**：外置记忆服务 + 自绘外壳，复杂度与不可控写工具面都高；见 [V1 Pivot](../../../notes/rejected/architecture/2026-11-27-v1-pivot.md)。
- **V2/V3**：本地 Markdown（`USER.md`、`shared/MEMORY.md`、席位记忆）、三档隔离、来源分轨提案、1-click 确认与撤销、热记忆增量。V3 增加 `TA 记得的` 会话视图，让「它记得的」在对话中可见（[V3 研究](../../_archive/research/261128-v3-personal-agent-ui-ux-architecture/README.md)）。
- **V5.5**：研究指出「记忆 3 处多头入口」「模型元数据挤占注意力」，提出「一件事只给一个入口」和元数据渐进披露（[V5.5 审计](../../_archive/research/261206-zero-confusion-native-ux/261206-dsh-native-ux-audit-and-owner-decisions.md)）。
- **V6**：知识、打法、成长提案与记忆并入同一抽屉，形成后来「记忆与成果」的多页签资产抽屉（[对话即养成](../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md)）。

**历史给出的三个教训**：

1. 每次迭代都增强了机制与安全性，**但记忆的用户模型没有随之重做**——从「本地文件」到「可以看/可以改的来源分轨」再到「能力抽屉」，用户看到的始终是系统内部对象。
2. V5.5 已经识别「多头入口」和「元数据噪音」，但实现收口没有把「移除主理人会话的全局记忆 Tab」列入完成项；当前代码仍保留该视图，和左栏「记忆」重复，截图再次证实。
3. 归档的 44 张收官卡中，记忆相关者大多是 261208/261209 等缺陷修复波次（编辑安全、焦点、失败态、布局、未保存草稿）。**修补很多，信息架构重做一次也没有。**

### 3.2 当前现场

- **会话视图**（[session-views.tsx](../../../packages/dsh-smart-assistant/src/client/conversation/session-views.tsx)）：在 `conversation.view` 注册 `TA 记得的`，主理人会话直接读 `USER.md`、`shared/MEMORY.md` 与席位记忆，用 `renderReadableBullets` 渲染；主理人视图只读，编辑按钮只是跳到全局记忆抽屉。截图里的 `Memory & Rules` 即此视图。
- **全局抽屉**（[memory-hub-panel.tsx](../../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx)）：当前隐含六个页签：全部 / 偏好与共识 / 资料库 / 打法库 / 承诺待办 / 交付文档；还有快捷记住、待审提案、冲突、技能编辑、知识搜索、交付卡片等能力。它在功能上很完整，但首页没有回答「它记得我什么」。
- **列表呈现**（[cards.tsx](../../../packages/dsh-smart-assistant/src/client/contract/cards.tsx) 的 `renderReadableBullets`）：直接显示 bullet 全文；截图可看到 `原话：…` 等来源文字混在正文里，未填写的模板提示也是 bullet。来源、行号、模板与真实记忆没有分层。
- **注意力面**（[action-board.tsx](../../../packages/dsh-smart-assistant/src/client/board/action-board.tsx)）：左栏「记忆」徽标把冲突、记忆提案和成长提案的数量相加；用户难以区分「必须决定」与「可选整理」。
- **数据范围事实**：`USER.md` 与 `shared/MEMORY.md` 会进入所有席位的主提示（[snapshot.ts](../../../packages/dsh-smart-assistant/src/core/brain/snapshot.ts)），所以「关于你」不是只有主理人可见；界面里的「谁能用」必须如实写「所有幕僚」。各席 `MEMORY.md` 只进入该席提示。
- **底部数据本身并不糟**：Markdown 本地存储、200 行 / 25 KB、来源原话、冲突冻结、一键撤销、技能/知识确认与三档隔离都可保留。问题是**呈现层和用户任务错位**。

### 3.3 问题诊断

1. **文件模型压过记忆模型**：用户想看「它记得我什么」，界面给的是两个 Markdown 文件。
2. **没有信息层次**：长期偏好、当前项目背景和一天前的会议事实同等醒目；来源原话、模板占位、元数据都挤在正文里。
3. **两个全局入口且职责混淆**：会话顶栏 `TA 记得的` 与左栏「记忆」重复；「记忆」抽屉又包含资料、打法、承诺、交付和多种待审队列，变成杂物间。
4. **把可选维护变成用户任务**：待审提案、成长提案、整理建议都加进徽标；用户不是不想管，而是不想被催着管。
5. **修理闭环不够顺**：「想忘掉/改一条」在会话视图里只能跳走；对话里说「忘掉」也没有对应的受控路径。
6. **DREAM 若只增加一个待审列表，会加重而不是缓解负担**：后台整理的价值应该是让普通维护无需用户经手，只把含义/风险变化留给用户。

## 4. DREAM 一手来源带来的约束

DREAM 在五个系统里不是同一个机制（完整一手对照与来源见 [DREAM 机制调研](../261215-dream-memory-and-skill-consolidation/261215-dream-mechanism-research.md)）。对本次体验设计最有用的结论：

- **名字是隐喻，不是产品**：OpenAI/Anthropic/Letta/火山方舟/OpenClaw 都在用「睡眠期记忆巩固」的隐喻，但触发、输入、输出与守卫各不相同。
- **触发方式多样**：cron（OpenClaw）、步数或压缩事件（Letta）、调用方决定（Anthropic/火山方舟）、空闲算力（Anthropic/Letta）。因此「到了某个钟点」不是 DREAM 的本质；本仓把触发与执行解耦，机会触发 + 待办 + 补跑，更符合本地桌面现实。
- **输入不可变、输出可弃 / 独立**：Anthropic Dreams API 默认写新 store，火山方舟输出独立 Memory Store，人工验收后才挂载。本仓 DREAM 也保持只读产物与人工确认。
- **写权限分级**：OpenClaw 三阶段只有深眠写长期记忆，影子试验只报告不写。本仓对应：微整理、睡眠进修、DREAM 深整理各司其职，技能/知识确认不动。
- **阈值门、证据与回滚**：不是每一条候选都值得打扰用户；安全改动应有阈值、记录、撤销路径。这支持「可选建议不涨徽标」「无损清理自动 + 撤销」的建议。
- **反面教训**：硬规则「只记失败」在 Anthropic 的实测里会降低记忆增益；共享页被多个 agent 并发写会互相覆盖（57/41）；过度写入让记忆变成噪声。这支持「少量、可审、可忘」的 UI 原则。

## 5. 方案探索

| 候选 | 做法 | 代价 | 结论 |
|---|---|---|---|
| **A. 美化现有文件列表** | 保留原始 bullet 列表，只调字号、卡片、间距 | 用户仍不知道什么重要、怎么改；文件模型仍在 | 不选 |
| **B. 记忆工作台 / 图谱 / 健康分** | 作成一个完整知识管理后台，提供图谱、统计、健康分 | 管理负担更重；与「别操心」相反；重包/重壳风险 | 不选 |
| **C. 模型生成摘要作为首页** | 用 LLM 生成一份「它记得你什么」的自然语言摘要 | 摘要漂移、不可逐条审计、与原文可能不一致；需要另一套证据链 | 首版不选；先做确定性分组与详情 |
| **D. 后台能力 + 可选信任窗** | 默认无感；打开看摘要；详情能修；一个入口；异常才打扰；DREAM 收进更多 | 需要一次真正的信息架构调整，并明确移除重复入口 | **推荐** |

推荐 D 的关键不是「加一个漂亮页面」，而是改变几个边界：

- **把「记忆是否工作」从「用户是否维护」里拿掉**：日常记忆靠自动捕获与后台维护；用户只看结果。
- **把「记忆」与「知识/打法/承诺/交付」分层**：首屏只回答「它记得你什么」；其他是「更多」或不属于记忆。
- **把「查看、修改、忘记、撤销」变成一条清晰路径**：摘要 → 详情 → 修改/忘掉；原始文件是高级层。
- **把「需要你决定」与「可选建议」分开**：只有前者产生徽标、dock 与决策卡；后者安静存在。

## 6. 推荐设计要点

完整验收与状态见 [记忆体验卡](../../issues/261215-memory-experience-redesign.md)。这里只记录研究层面的要点：

### 6.1 三层体验

- **L0 无感**：对话干净会话的微整理、后台 DREAM、无损清理自动走；用户明确说「记住」时给一条轻回执与撤销；只有冲突、外源、重大变化才问。
- **L1 一眼**：打开「它记得的」首页，先看三组摘要（关于你 / 一起记得的事 / 幕僚各自记得的）+ 需要你决定。
- **L2 动手**：详情里有来源、谁能用、修改/忘掉/撤销；原始文件与整理记录在「更多」。

### 6.2 信息架构

- 左栏底部「记忆」→「它记得的」是唯一全局入口；移除主理人会话顶栏的全局记忆 Tab。
- 首屏不再有六个资产页签；`它学会的做法`、`资料`、`整理记录`、`原始文件` 收在「更多」；`承诺待办`、`交付文档` 不占记忆首页。
- 首页每个区域默认显示少量条目，有「全部」展开；长条目和来源原话折叠；模板占位不显示；没有内容就不显示该区域。
- 全局搜索跨记忆/来源；详情显示真实scope（所有幕僚 / 只有该幕僚）、来源或诚实推断、时间、改/忘。
- 对话侧：明确「记住」有轻回执；「忘掉 / 改」的目标是可在对话中完成（需要宿主受控修订入口，按切片推进）；「你记得我什么」给短摘要并指向记忆首页。

### 6.3 DREAM 的用户面

- 位置：「它记得的 → 更多 → 整理记录」。不单占页签、不默认显示整理状态。
- 可选建议不进全局徽标/dock；决策项才进现有提醒面。
- 推荐宽严：**无损清理自动并记录撤销**（精确重复、模板占位、纯格式）；**语义合并/改写/删除、冲突、跨作用域、技能/知识变更**仍需确认。这条与 DREAM 卡当前「全部只提案」不同，已作为两卡的共同未决问题。
- 机制（机会触发、pending 待办、账本、证据门、单飞、隔离）照 DREAM 卡；本稿不改变它。

### 6.4 不变的东西

- 本地 Markdown 文件仍是唯一事实源，不新建第二份「摘要记忆」。
- 记忆 200 行 / 25 KB、冲突冻结、来源分轨、污点隔离、技能/知识确认、三档隔离全部保留。
- 不改 `vendor/dsh`，不引入外部记忆服务/向量库/第三方向量或重包。
- 不改知识入库规则、席位权限与工具切档。

### 6.5 内部状态、数据底座与容错（摘要）

DREAM 的生成与用户确认后的应用是两条不同的写路径，必须都支持「断断续续、可能被中断、可能人为或模型出错」的现实。完整设计见 [状态与容错深潜](./261215-dream-state-and-fault-tolerance.md) 与 [可交互崩溃模拟](./261215-dream-state-and-fault-tolerance.html)；这里只记四条结论：

- **四层状态**：事实层（用户记忆/技能文件）不能丢；工作队列层（提案/冲突）未决不能静默裁；作业层（`shared/dream/` 的请求、运行、检查点、应用记录、快照）新增且宿主私有；派生/易失层（prompt 快照、索引、UI、内存锁）永远可重建。
- **一条可恢复作业**：请求先持久化 → 领取租约 → 读快照 → 模型对账 → 校验并暂存（`staging`）→ 幂等发布；中断保留 `stage/checkpoint`，下次机会从安全边界续跑；中断不等于失败。
- **两种写协议**：DREAM 生成绝不写事实层；发布用 `runId + opKey` 幂等补齐。用户确认后的应用先写 `intent` + 前后哈希/前快照，再原子写文件、更新状态；恢复三分支（后像=完成 / 前像=退回 / 都不是=不覆盖，交人核对），撤销逆向执行。
- **并发与保留**：租约 owner/generation 围栏防旧进程/HMR 重叠提交；未决提案永不自动裁剪，队列到上限应停止生成而非淘汰旧的；模型调用有限重试，错误有码，不发布半成品。

## 7. 开放决策

1. **会话顶栏的全局记忆 Tab 是否移除**：建议移除。
2. **DREAM 的宽严**：是否允许无损清理自动执行并留撤销记录；建议允许，语义改动仍确认。
3. **「更多」里放什么、哪些移出记忆**：建议 `它学会的做法 / 资料 / 整理记录 / 原始文件` 进「更多」；`承诺待办 / 交付文档` 移出记忆首页（本轮可先移入「更多」，归属另立切片）。
4. **页面称呼**：左栏仍「记忆」，首页标题用「它记得的」；建议默认层不出现文件名/`scope`/`confidence`。

## 8. 给下一位 reviewer 的检查清单

- **用户目标**：这份设计是否真的让「不关心记忆的人」长期不用打开记忆页，也不会失去连续性？打开的人是否能在首屏看懂「它记得什么」，并在两步内修正一条？
- **历史一致性**：V5.5 的「一个入口」与「元数据渐进披露」是否真正落实？本稿引用的归档与代码事实是否准确？是否重新踩了 V1 外置服务、并行 UI 壳或重型工作台的禁区？
- **体验负担**：是否有任何可选维护被做成了徽标、dock 或常驻提醒？「需要你决定」是否确实只保留必须由人决定的冲突/风险？无损清理与语义改动的界线是否清楚？
- **DREAM 一致性**：机会触发、pending 补跑、账本、证据门、隔离与单飞是否与 DREAM 卡一致？是否没有把 DREAM 做成新的待办收件箱？模型/证据/宽严的建议是否与一手来源一致？
- **状态与容错**：DREAM 作业与记忆应用在崩溃、HMR、模型超时、外部改动、重复点击、人误批/Agent 误判时是否都能明确恢复或停止？未决提案是否会被队列裁剪？是否有一个泄漏或静默覆盖的路径？
- **数据与安全**：是否保留 Markdown 事实源、200 行 / 25 KB、污点与密级隔离、技能/知识确认？「谁能用」是否如实反映 `USER.md` / 共享记忆对所有席位的注入，以及席位记忆只给该席位？
- **呈现与验收**：HTML 原型的交互是否与文字设计一致？验收是否覆盖反例（无内容、失败、中断、外部改动、未加载模板、权限/范围、长列表）？4 个开放决策是否确实还没定，而不是假装已定？
- **可读性**：HTML 里的示例是否仅是示意、没有带入真实敏感数据？HTML 与两份 issue 卡、DREAM 一手来源之间是否有冲突？

## 9. 证据与链接

- 用户当前 UI 现场：2026-12-15 截图（会话的 `TA 记得的 / Memory & Rules`）；本稿不复制其中的个人内容。
- 代码：[session-views.tsx](../../../packages/dsh-smart-assistant/src/client/conversation/session-views.tsx) · [memory-hub-panel.tsx](../../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx) · [cards.tsx](../../../packages/dsh-smart-assistant/src/client/contract/cards.tsx) · [action-board.tsx](../../../packages/dsh-smart-assistant/src/client/board/action-board.tsx) · [snapshot.ts](../../../packages/dsh-smart-assistant/src/core/brain/snapshot.ts)
- 现态合同：[data-model.md](../../../docs/contracts/data-model.md) · [security.md](../../../docs/contracts/security.md) · [presets.md](../../../docs/contracts/presets.md) · [product.md](../../../docs/contracts/product.md)
- 现行决定：[面向普通用户的桌面私人助理 UX](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md) · [对话即养成](../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md)
- 否决边界：[V1 Pivot](../../../notes/rejected/architecture/2026-11-27-v1-pivot.md) · [平行 UI 壳](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)
- 归档研究：[V3 进阶层级](../../_archive/research/261128-v3-personal-agent-ui-ux-architecture/README.md) · [V5.5 审计](../../_archive/research/261206-zero-confusion-native-ux/261206-dsh-native-ux-audit-and-owner-decisions.md) · [V6 能力增长可行性](../../_archive/research/261206-conversational-capability-growth/261206-dsh-native-capability-growth-feasibility.md)
- 归档问题卡：[settled_issues 索引](../../_archive/settled_issues/README.md)（44 张收官卡；记忆相关以 261208/261209 缺陷修复波次为主）
- DREAM 一手调研：[261215-dream-mechanism-research.md](../261215-dream-memory-and-skill-consolidation/261215-dream-mechanism-research.md)
- 状态与容错深潜：[261215-dream-state-and-fault-tolerance.md](./261215-dream-state-and-fault-tolerance.md) · [HTML 崩溃模拟](./261215-dream-state-and-fault-tolerance.html)
- 行动卡：[261215-memory-experience-redesign.md](../../issues/261215-memory-experience-redesign.md) · [261215-dream-consolidation-mechanism.md](../../issues/261215-dream-consolidation-mechanism.md)
- 评审交接：[261215-review-brief.md](./261215-review-brief.md)
- 评审演示：[261215-memory-experience-presentation.html](./261215-memory-experience-presentation.html)
