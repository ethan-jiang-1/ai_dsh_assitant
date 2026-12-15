---
topic: 记忆体验重构与全插件入口减法：历史审计、真实数据规范与已收敛终版设计
intent: 沉淀「从文件账本到它记得的」终版 UX 与全插件信息架构设计，直接喂养 261215-memory-experience-redesign 切片落地
---

# 记忆体验重构与全插件入口减法：研究底稿

> 日期：2026-12-15
> 唯一终版交互呈现：[终版交互体验与容错 HTML](./261215-memory-and-dream-experience.html)
> 消费者收口卡：[记忆体验卡](../../settled_issues/261215-memory-experience-redesign.md)（`已结`）· [DREAM 机制卡](../../settled_issues/261215-dream-consolidation-mechanism.md)（`已结`）

## 0. 终版核心结论

**把记忆从「文件账本 / 6 页签杂物间」重塑为「后台能力 + 一个极轻的信任窗」，并通过全插件范围的减法消除多头入口与静默失忆。**

1. **L0 无感、L1 一眼、L2 两步可撤**：用户平时不用打开或清理记忆；后台微整理与 DREAM 维持记忆新鲜，只有存在真实矛盾、外源风控、或必审技能/知识变更（`attention === 'decision'`）时才出现在徽标与 `ambient-dock`。打开时第一屏是去噪后的「它记得的」；修改、忘掉、裁决直接在行内两步完成并进入底部持久「最近变化」多步撤销栈。
2. **全插件唯一入口（做真减法而非搬进「更多」）**：全局注销 `conversation.view` 上的 `CABINET_MEMORY_VIEW_ID`（全会话顶栏统一收敛为 `对话 | 进展与成果`），将 1v1 专席「安全与权限边界 + 跳转该席记忆深链」迁入专席态 `进展与成果`；彻底下线左栏「幕僚 → 原始档案编辑」中隐藏的 `USER.md` / `shared/MEMORY.md` / `shared/commitments.md` 与冲突操作；`交付文档`（含 `☆ 标为标杆案例`）与 `承诺待办`（含逾期复审）彻底分家至右栏与进展/规矩。左栏「记忆」只保留清晰的**双透镜**：`它记得的`｜`学会的打法与资料`，外加顶栏 `[+ 记一条]` 与页脚维护入口 `后台整理记录` · `原始文件`。
3. **以真实磁盘数据形态与提示词注入预算为准**：解析过滤老用户 `USER.md` 遗留模板占位行；默认剥离正文内联 `｜原话：`（收进详情）；仅同主题 `>=2` 条时才聚合成 `<details>` 折叠组，无冒号散句平铺展示；详情页诚实披露全局记忆「含可联网查证的外联幕僚」，手改后诚实更新溯源；当超出 `snapshot.ts` `2,500` / `3,000` 字符携带上限时在首屏诚实提醒末尾未注入对话。
4. **DREAM 融入与极窄无损自动化**：DREAM 纳入非内密 `primary` 席 `advisors/<primary>/MEMORY.md`；生成阶段与所有模型输出严格只读只提案；极窄自动无损清理仅限于逐字/空白归一重复合并与出厂模板占位剔除（禁自动补冒号改写式格式统一，以免改变 `BULLET_HEADING_RE` 冲突检测语义），并同样经统一写门面写入 `applies/` 进入撤销栈。

## 1. 用户目标与设计范围

用户 2026-12-15 立题原话：

> 用户尽量别操心，这是最好的体验，因为你是智能体嘛。但万一他要操心的话，他也得有个挺好的套路、挺清晰的做法，不要给用户过大的负担，但还是有足够的能耐。

覆盖范围：

- **全插件入口拓扑**：左栏「记忆」、会话顶栏（主理人与专席）、左栏「幕僚」面板、右栏「成果速览」/「进展与成果」与对话内记忆路径的完整职责切分。
- **记忆面板主屏与次级视图**：「它记得的」分组/过滤/搜索/新增/原地详情与修改忘掉/冲突外源核对/携带容量诚实提示/多步独立撤销栈；「学会的打法与资料」透镜；「后台整理记录与恢复」；「原始文件（高级）」。
- **与 DREAM 机制的体验衔接**：注意力分级（`decision` vs `optional`）、只读冲突指针与异常退路（`needs_attention` / 索引重建）。

不在范围：

- 不引入外置记忆服务、向量数据库、第三方重包或独立平行 UI 壳；不修改 `vendor/dsh/`。
- 不改变三档物理隔离合同、知识库入库安全门与技能确认规则。

## 2. 历史脉络与根因诊断

### 2.1 历史版本脉络（V1 → V6 的核心教训）

- **V1（已否决）**：外置记忆服务 + 自绘外壳，复杂度与不可控写工具面过高，确立本地 Markdown + DSH 原生插槽路线（[V1 Pivot](../../../notes/rejected/architecture/2026-11-27-v1-pivot.md)）。
- **V2 / V3**：建成 `USER.md` / `shared/MEMORY.md` / 席位 `MEMORY.md` 三层存储、来源分轨与 1-click 撤销，同时加入 `TA 记得的` 会话视图（[V3 研究](../../_archive/research/261128-v3-personal-agent-ui-ux-architecture/README.md)）。
- **V5.5**：指出「记忆 3 处多头入口」「模型元数据挤占注意力」，提出单入口与渐进披露（[V5.5 审计](../../_archive/research/261206-zero-confusion-native-ux/261206-dsh-native-ux-audit-and-owner-decisions.md)），但收口未全局拆除会话顶栏 Tab 与 `幕僚` 面板编辑器。
- **V6**：能力增长将知识库、打法、成长提案并入记忆抽屉（[对话即养成](../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md)），抽屉演变成包含 6 个无关页签的资产杂物间。
- **44 张历史归档卡**：主要是 261208/261209 等编辑安全、焦点与故障修补波次；**过去每次只做「加法叠层」，始终缺少全插件范围的「减法归位 + 数据通路闭环」**。

### 2.2 源码与现场盘点锁定的七项具体问题

1. **全插件 4 处重叠入口**：① `memory-hub-panel.tsx` 6 页签主抽屉；② `session-views.tsx` `conversation.view` 上的 `TA 记得的`；③ `cabinet-panel.tsx:514, 550-600` 隐藏的第 3 套 `USER.md`/`shared/MEMORY.md`/`commitments.md` 与冲突编辑器；④ `action-board.tsx:467` 与 `ambient-dock.tsx` 把冲突/记忆/成长提案无条件混加提醒。
2. **DSH `conversation.view` 槽位真相**：`vendor/dsh/packages/client/ui-conversation/src/client/apply.ts:210-222` 对 `conversation.view` 的遍历无 `sessionId` 隐藏过滤，必须全局注销 `CABINET_MEMORY_VIEW_ID`，同时把 1v1 专席原寄居于此的「安全与权限边界」迁入专席 `进展与成果`（附跳转到该幕僚记忆的深链）。
3. **非记忆资产悬空风险**：`memory-hub-panel.tsx:884-1001` 持有全仓唯一的逾期承诺交互（`延期 1 天 / 改口径 / 作废`），`L1041-1050` 持有 `☆ 标为标杆案例`（`toggle-golden`）。若仅从记忆抽屉拿走而不明确归宿，会造成功能退化。
4. **真实磁盘格式与渲染错位**：`proposals.ts:245` 写入的 `｜ 原话：「…」 ｜ 引申：…` 混在列表正文中；老用户 `USER.md:8` 存在种子引导行且 `seed.ts:106` 不覆写旧盘文件；大量真实共享记忆是没有粗体冒号的散句，简单按主题折叠会把 10 句话变成 10 个只有 1 条的手风琴。
5. **编辑失真与溯源淘汰**：手改简短正文会撞断 `matchMemoryProposal` 或留存与新文不符的旧原话；`MAX_PROPOSALS = 40` 在两个月后把老记忆溯源淘汰掉，令「为什么记这个」失效；6 秒单槽 Toast 在连续删 2 条时会丢掉前一条的撤销能力。
6. **提示注入截断盲区**：`snapshot.ts:191-196` 将 `USER.md` 限制在 `2,500` 字符、`shared/MEMORY.md` 限制在 `3,000` 字符并切掉尾部，而新记忆恰恰追加在末尾，造成「界面全显示且声称全部生效，对话模型却看不见末尾新规矩」。
7. **安全范围认知错觉与外源防误触**：「谁能用：所有幕僚」会掩盖带有公网能力的 `cabinet-external` 同样接收 `USER.md` 与 `shared/MEMORY.md` 的事实；首页冲突若不保留外源确认门槛与撤销能力，一次手滑即覆盖原规矩。

## 3. 全插件信息架构与减法方案

### 3.1 入口与职责总表

| 界面位置 | 终版职责 | 收敛 / 迁出规则 |
|---|---|---|
| **左栏「记忆」**（全局唯一） | 首页双透镜：`它记得的`｜`学会的打法与资料`；头栏搜索 + `[+ 记一条]`；页脚 `后台整理记录` · `原始文件` | 接管全部记忆查看/改/忘/新增/冲突/整理，不再放交付、承诺、例程 |
| **会话顶栏（全部会话）** | 统一为清爽两栏：`对话 ｜ 进展与成果` | 全局注销 `CABINET_MEMORY_VIEW_ID`；1v1 专席 `进展与成果` 顶部展示安全隔离边界 + 去该席记忆深链；临时会话留防失忆提示 |
| **左栏「幕僚」** | 仅负责席位编队、`SOUL.md` 人格、工具档位与派单审计 | 彻底删除 `USER.md` / `shared/MEMORY.md` / `commitments.md` 与冲突裁决按钮 |
| **右栏「成果速览」 / 会话「进展与成果」** | 拥有 `交付文档`（含 `☆ 标为标杆案例`）与 `承诺待办`（含 `延期 1 天 / 改口径 / 作废` 逾期复审） | 承诺待办也可在左栏「规矩」联查；彻底退出记忆面板 |
| **左栏角标 & `ambient-dock`** | 只统计与展示 `attention === 'decision'`（冲突、外源越界、必审技能/知识） | DREAM `optional` 建议静默，不涨数字、不弹浮条 |

### 3.2 左栏「记忆」面板细部规范

- **透镜 1 · `它记得的`**：
  - **按需浮现区**：
    1. `需要你决定`（仅存在未决冲突、`untrustedContext` 确认或 `needs_attention` 故障时显示；含 `🌐 来自外部网页会话` 显式勾选核对门槛，裁决走写门面并进撤销栈）。
    2. `对话携带容量提示`（实时对照 `snapshot.ts` `2,500` / `3,000` 字符预算：预算内给出极轻健康徽标或静默，超限时标红提示末尾 N 条暂未带入新会话并一键跳转「现在整理」）。
  - **三段记忆列表**（`关于你` · `一起记得的事` · `幕僚各自记得的`）：
    - 解析过滤已知出厂种子占位行（如 `（首次对话或随时手动补充…`），列表剥离 `｜ 原话：` / `｜ 引申：`；空分区隐藏（全空时给清晰引导语而非占位假条目）。
    - 同主题/粗体前缀下 **`>= 2` 条**才收成 `<details>` 分组（首组默认展开），无冒号散句或孤立条目直接平铺。
    - 每行右侧在悬停/键盘聚焦时显示 `[改]` `[忘掉]`；点击整行原地展开详情（免全屏弹窗中断浏览/搜索上下文）。
    - **详情内容**：① `为什么记这个`（原话与来源会话链接，推断归纳则诚实写明；若被用户手动修改，诚实标注为「你于 MM/DD 手动修改」并清理不匹配旧原话拼接）；② `谁能用`（全局记忆诚实写：`所有幕僚（含可联网查证的外联幕僚；敏感数据请放机密库或内密席）`；单席记忆写明：`仅该幕僚`；`cabinet-sealed` 标注物理隔离）。
  - **持久「最近变化（多步独立撤销栈）」**：修改、忘掉、新增、冲突裁决、自动去重与采纳整理建议全部落入页面底部可独立触发的撤销列表（底层走行级逆补丁），不再受单槽 6 秒 Toast 覆盖。
- **透镜 2 · `学会的打法与资料`**：
  - 完整保留 V6 习得打法（启停、查看/编辑 `SKILL.md`、命中计数展示）与本地知识库（分类标识 + 4ms FTS5 实时试搜输入），彻底脱离「它记得的」首屏而不丢失任何既有功能。
- **页脚次级维护入口**：
  - `后台整理记录与恢复`（DREAM 状态卡、手动「现在整理」、冲突只读跳回指针、自动无损去重记录、可选建议与证据、`needs_attention` 与索引重建出口）；
  - `原始文件（高级）`（保留 `USER.md` / `shared/MEMORY.md` / 各席 `MEMORY.md` 直接编辑兜底）。

### 3.3 对话内的记忆路径

- **「记住…」或回复点「记住这条」**：成功写入后在对话内呈现带 `[为什么] [撤销]` 的轻回执；后台 45s 微整理不刷屏弹窗。
- **「忘掉 / 改」**：由宿主受控修订入口承接，先按语义匹配候选，歧义时列候选项让用户确认，执行后同样落 `applies/` 并可撤销。
- **「你记得我什么」**：主理人先以一段短摘要回答，并引导可随时点左栏「记忆」查看详情或修订。

## 4. 方案比较结论（D 终版收敛，其余淘汰）

| 候选路线 | 结论与理由 |
|---|---|
| A. 仅做视觉微调、保留文件列表 | 淘汰。无法改变「一堵原始文件墙 + 4 入口重叠 + 3,000 字截断不知情」的结构病根。 |
| B. 重型知识管理工作台 / 关系图谱 / 健康分 | 淘汰。加重用户负担且违反不另起并行外壳、不引重包原则。 |
| C. LLM 生成全局「记忆综述」取代条目列表 | 淘汰。存在幻觉与口径漂移风险，且破坏逐条审计与行级修改撤销。 |
| **D. 后台自动 + 极轻信任窗 + 全插件减法 + 真实通路闭环** | **唯一终版采纳**。以确定性去噪条目、全插件单一入口、真实预算守卫与多步可撤销支撑长期免操心信任。 |

## 5. 不变的数据与安全合同

- 本地 Markdown（`USER.md`、`shared/MEMORY.md`、`advisors/<id>/MEMORY.md`）与技能/知识文件仍是唯一事实源，不额外建第二套抽象摘要库。
- `200` 行 / `25 KB` 硬上限与「净收缩总是允许」、冲突冻结、`untrustedContext` 风险确认门、`cabinet-sealed` 三档隔离全面保留；新增 `shared/dream/` 控制面整树硬拒绝。

## 6. DREAM 在体验层的衔接

- `后台整理记录` 收在「记忆」页脚次级维护页，不单占顶部主透镜，也不借左栏红点刷存在感。
- 生成阶段与全部模型输出（`append | rewrite | merge | delete`）及睡眠综合建议只产提案；确定性无损自动清理仅限同文件精确/空白归一重复行与已知出厂模板占位剔除，且经 `MemoryWriteFacade` 留可撤销记录；二级页冲突仅提供跳回「需要你决定」的只读指针，杜绝两套按钮。

## 7. 已收敛的关键架构与体验决策

| # | 决策点 | 终版拍定结果（不再保留未决分叉） |
|---|---|---|
| **1** | 会话顶栏 `TA 记得的` 与全插件入口收敛 | 全局注销 `CABINET_MEMORY_VIEW_ID`（全会话顶栏统一 `对话 | 进展与成果`）；专席安全与权限边界迁入专席 `进展与成果`；下线 `幕僚` 面板记忆/冲突编辑。 |
| **2** | 非记忆资产与「更多」归位 | `交付文档`（+标杆）回右栏/进展；`承诺待办`（+逾期复审）回进展/规矩；记忆面板采用 `它记得的 | 学会的打法与资料` 双透镜 + 页脚 `后台整理记录 · 原始文件`。 |
| **3** | 脏数据呈现与撤销交互 | 读侧过滤旧模板占位、去内联 `｜原话：`、`>=2` 才折叠、散句平铺；悬停 `[改]/[忘掉]` + 原地详情；诚实范围含外联席说明、手改更新溯源；底部持久多步独立撤销栈。 |
| **4** | 极窄自动无损清理边界 | 生成阶段 100% 只读只提案；自动清理仅限逐字重复合并与已知出厂占位剔除（禁自动加冒号格式统一），经统一写门面入 `applies/` 留撤销。 |
| **5** | 注入预算对齐 | 首屏容量提醒与 DREAM 到期门槛共同对齐 `snapshot.ts` `2,500` / `3,000` 字有效注入上限，不再放任尾部新记忆静默被切。 |
| **6** | 产品与机制命名 | 用户界面统一用「记忆 / 它记得的 / 后台整理记录」，不暴露 `USER.md` / `scope` / `confidence` 给默认浏览层；`DREAM` 作为工程架构命名留在文档与代码里。 |

## 8. 证据与参考索引

- 终版交互原型：[261215-memory-and-dream-experience.html](./261215-memory-and-dream-experience.html)
- 底层状态与容错底稿：[261215-dream-state-and-fault-tolerance.md](./261215-dream-state-and-fault-tolerance.md)
- DREAM 外部一手调研：[261215-dream-mechanism-research.md](../261215-dream-memory-and-skill-consolidation/261215-dream-mechanism-research.md)
- 关键源码对照：[session-views.tsx](../../../packages/dsh-smart-assistant/src/client/conversation/session-views.tsx) · [memory-hub-panel.tsx](../../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx) · [cabinet-panel.tsx](../../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx) · [action-board.tsx](../../../packages/dsh-smart-assistant/src/client/board/action-board.tsx) · [ambient-dock.tsx](../../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx) · [cards.tsx](../../../packages/dsh-smart-assistant/src/client/contract/cards.tsx) · [snapshot.ts](../../../packages/dsh-smart-assistant/src/core/brain/snapshot.ts) · [proposals.ts](../../../packages/dsh-smart-assistant/src/core/brain/proposals.ts) · [seed.ts](../../../packages/dsh-smart-assistant/src/core/brain/seed.ts)
- 现态合同与历史决定：[data-model.md](../../../docs/contracts/data-model.md) · [security.md](../../../docs/contracts/security.md) · [presets.md](../../../docs/contracts/presets.md) · [product.md](../../../docs/contracts/product.md) · [面向普通用户的桌面私人助理 UX](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md) · [对话即养成](../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md) · [平行 UI 壳否决](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)
