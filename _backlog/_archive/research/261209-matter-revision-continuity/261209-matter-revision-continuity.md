---
topic: 同一件事多次改口被拆成多张事项卡——根因、DSH 现成能力盘点与最小改动方案
intent: 记录 2026-12-09 实机侧栏暴露的「一件事改口 N 次 = N 张卡」问题，用一手代码与真实台账定位根因，掂量各候选方案的用户收益与框架代价，给出「先查、拿不准就问、没有才新开」的最小落地形态
---

# 同一件事的多次改口：先查、拿不准就问、没有才新开

> 调研时间：2026-12-09 ｜ 仓库基线：`d53fa84`（master）｜ 证据：dev 实例 `runtime/harness-home/cabinet/shared/matters.json` 真实台账 + 截图 [sidebar-before.jpg](sidebar-before.jpg)。

## 一、用户看到了什么

截图里左栏「手头的事」12 张卡，用户圈出其中 4 张。它们在用户心里是同一件事——**太太的聚会**——的几次改口：

| 立项 | 事项标题 | 与「太太的聚会」的关系 |
|---|---|---|
| 11-29 | 太太的 BBQ Party | 起点 |
| 11-30 | 户外Party采购方案（水果+烧烤） | **说不准**：可能是 BBQ 的补充子任务，也可能是另一场 Party（Topics 里另有「室外大派对采购筹划」） |
| 12-03 | 芭比主题派对策划 | 改口 |
| 12-05 | 太太聚会改川菜大餐厅（60+人） | 改口，正文自述「整体换口径：从 Barbie/BBQ 小型派对改为川菜餐厅」 |
| 12-09 | 太太聚会改郊外Camping（60+人） | 改口（截图后今天又新开一张） |

同样的形状在台账里还有两组：**AI 收购**（`AI 公司收购` → `AI公司收购谈判打法` → `AI收购：融资与收购次序重排`）与**研发设备**（`研发购置设备：预算核查与答复方案` → `研发设备方案改双部门共用版`，`研发部门改造与工具投资` 是否同一件说不准）。**13 张卡，用户心里大约 6–7 件事。**

还有一个反向陷阱：`销售团队外出Party与预算申请` 与「太太的聚会」共享「Party」，却完全不是一件事。**关键词相似不等于同一件事**——这决定了匹配不能交给宿主的字符串启发式。

用户的直接诉求（原话归纳）：作为有记忆的智能体，应当能判断这是一件事的多次变化；**确信不了就反问用户**；需要一个让人和智能体都清楚的概念；**没有的才是新的**；并且**框架不必大动干戈**。

## 二、根因：智能体决策时看不见自己的台账

不是模型不够聪明，是它在该判断的那一刻**拿不到判断所需的信息**，宿主又只用最笨的规则兜底：

1. **立项时看不到已有事项。** 主理人的系统提示是**按会话冻结**的快照（[`brain-hooks.ts` `getOrFreezeSnapshot`](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts)，为 prompt cache 友好），[`snapshot.ts`](../../../../packages/cabinet-core/src/brain/snapshot.ts) 只注入「客厅分诊」规则，**不注入任何事项清单**。技能 [`decision-routing` 第 4 条](../../../../packages/dsh-smart-assistant/presets/assistant/skills/decision-routing/SKILL.md)要求「用已有事项的**确切标题**调用 `cabinet_open_matter` 来转交」——模型只能凭记忆猜标题。
2. **宿主只认标题全等。** [`matter-coordinator.ts` `runOpenMatter`](../../../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) 的复用条件是 `normTitle(m.title) === normKey`（去空白 + 小写后全等）。「太太的 BBQ Party」与「太太聚会改川菜大餐厅」永远不等，于是每次改口都新建一个原生根会话 + 一张卡。
3. **台账里的强信号没人用。** 「改川菜」与「改 Camping」两张卡的 `originSessionId` 相同（同一个分话题会话里先后说的），照样被拆开。

推论：**只要让模型在立项那一刻看到候选清单，并允许它按 `matterId` 续接，问题的大头就消失了**；剩下拿不准的少数情况，交给用户一键裁决。

## 三、DSH 与本仓已有什么（一手核实）

| 需要的能力 | 现成载体 | 结论 |
|---|---|---|
| 拿不准时问用户 | 原生 `tool-ask-user` + `ui-user-questions`（dev profile 已组装；选项芯片、`(recommended)` 预高亮、一键回答；本仓技能第 5 条已要求优先用它） | **直接用，零新增** |
| 同一件事的续接 | `runOpenMatter` 已有「复用 → `agent.followup` 转交 → 继承来源污点 → `reused: true`」整条链；客户端事项卡已渲染 `reused` 态 | **只需把匹配键从「标题全等」放宽为「显式 `matterId`」** |
| 续接已归档的事 | `reopenMatter` 已存在（客户端点归档事项即调用） | **直接复用** |
| 改口后标题跟着变 | 原生 `sessionController.rename`（立项时已在用） | **直接复用** |
| 旧方案「已被取代」 | 交付物自述契约 [`deliverable-contract.ts`](../../../../packages/cabinet-core/src/roster/deliverable-contract.ts) 已识别 `superseded` / `已取代` / `已作废` / 「本方案已被…取代」横幅；关档的交付不再进「等你拍板」；技能「Drafts and finals」已写明「rework bumps the version, and the old version stays readable」 | **零新机制，只需在技能里点名写法** |
| 一件事越聊越长 | 原生 `compaction-basic` + `tool-result-pruner`（dev profile 已组装） | **长度问题由 DSH 承接，不必为每次改口新开会话** |
| 侧栏一事一行 | 现行 `action-board` 就是「一事一行」 | **改口不再新开卡，侧栏零改动** |
| 跨会话全文检索 | `ctx.sessionQuery`（`session-query-sqlite` 已组装）；模型面工具 `tool-session-query` 为上游 experimental opt-in | **本轮不用**，理由见 §五-3 |

## 四、推荐方案：先查、拿不准就问、没有才新开

一个用户可见概念，不新增第二个词：**「事」= 一张卡 = 一个原生会话**。改口、补充都发生在这件事的会话里，旧方案以「已被取代」留档可读。用户看到的就是「这件事现在是什么样、之前改过什么」，而不是一排看起来同样有效的卡。

### 4.1 立项那一刻把候选清单塞进工具结果（不进系统提示）

给 `cabinet_open_matter` 加两个可选参数：

- `matterId`：续接这件已有的事（已归档则先 `reopenMatter`）。可同时传新 `title`，宿主经原生 `rename` 改名（如「太太的聚会（郊外 Camping）」），摘要照旧由 brief 刷新。
- `asNew: true`：已对照过清单，确认是新的一件事。

两者都没传、又没有标题全等命中、且存在可比对的事项（未归档 + 近 30 天归档）时，**宿主不立项**，返回 `needsChoice` 与候选清单（每件一行：`matterId` / 标题 / 状态 / 一句话摘要 / 最近更新，按最近更新取前 15）。渲染给模型的指令只有三句：

1. 明显是同一件事的改口或补充 → 带 `matterId` 再调一次；
2. 明显是新的 → 带 `asNew: true` 再调一次；
3. 拿不准 → 用 `ask_user_question` 问主人**一次**，推荐项放第一，选项形如「改『太太的聚会』现行方案（recommended）/ 在原方案上补充 / 这是另一件新事」，再按回答调用。

三条边界（落地可行性核对时发现，缺一条就会回归）：

- **门控只加在模型工具路径**（`roster-bridge` 的 `cabinet_open_matter` execute），不进 `MatterCoordinator.openMatter` 本体。客户端「新建事项」路由 `POST /api/cabinet.matter create` 是主人亲手点的，不该被拦；直接调 `openMatter` 的既有 host 测试也因此不受影响。
- **同轮兄弟事项不算候选**。一次交办两件无关新事时，第一件刚建好就会出现在第二件的候选里，把现有「客厅一拆多」流程（eval `lobby-multi-matter-split-2`）拦成一次多余的往返。按「同一来源会话、本轮内由本工具新建」排除，轮次起点复用 `MatterCoordinator.onTurnStart`。
- **客户端不得把 `needsChoice` 结果画成一张新事项卡**。现行 [`matter-cards.tsx`](../../../../packages/dsh-smart-assistant/src/client/conversation/matter-cards.tsx) 对每个 `cabinet_open_matter` 结果都渲染 MatterCard（取不到 `matterId` 时退化为「新事项 · 办理中」），turnTail 选择器也会收它。结果头用独立前缀 `[cabinet_open_matter needs_choice | …]`，两处选择器跳过它，toolview 只画一行「核对已有事项」。

为什么放工具结果而不是系统提示：系统提示按会话冻结，长客厅会话里的清单会过期；放每轮注入又让每次请求都多付 token 并打碎 KV 缓存。工具结果**只在立项时出现、永远是最新、零常驻成本**。模型本身就是最好的语义匹配器——它能分清「太太的聚会」与「销售团队 Party」，宿主正则分不清。

### 4.2 续接 = 现有的转交链

带 `matterId` 时走与今天「标题全等复用」完全相同的路径：继承来源污点 → 往事项会话 `followup` 一条转交消息 → 状态回到 `active` → 客厅一行安静回执 → 事项卡显示「已转交」。**不 fork 客厅历史**，与[多事项隔离决策](../../../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md)的 Clean Handoff 一致（续接的是同一件事自己的会话，不跨事项）。

### 4.3 旧方案的去向写在交付物里

技能补一句：改口替换了原方案时，事项会话把旧交付包的状态行改为「已被 `<新交付目录>` 取代」，新方案另出一包。宿主现有契约自动把旧包视为关档：它的待拍板项不再冒出来，事项状态按新包重算。版本历史 = 交付目录的日期序列 + 会话里的改口记录，不需要新字段。

### 4.4 「拿不准就问」的分寸

- 每件事只在立项那一刻问一次；能从上下文推出来的不问（例如同一会话里刚聊过的事）。
- 只给芯片，不让用户写段落；推荐项放第一。
- 不对用户露出任何内部 ID 或「会话 / 事项台账」之类的工程词。

### 4.5 存量重复怎么办

不做后台迁移。新规则上线后，模型第一次在候选清单里看到「太太的…」五张卡时，可以顺手问一句「这几张看起来是同一件事，要把旧的归档、只留最新那张吗？」；归档沿用现有行菜单「✓ 结案沉淀并归档」（归档时已有记忆巩固）。用户也可以自己手动归档。

### 4.6 改动面估算

| 面 | 改什么 | 量级 |
|---|---|---|
| host | `matter-coordinator.ts`：`matterId` / `asNew` 分支、候选清单、续接时可选 rename 与 reopen | 小 |
| host | `roster-bridge.ts`：工具 schema、`needsChoice` 渲染文案 | 小 |
| 提示 | `decision-routing` 第 4 条改写为「先查、拿不准就问、没有才新开」+ 交付取代写法；`snapshot.ts` 客厅分诊一句对齐 | 小 |
| client | `matter-cards.tsx`：turnTail 与 toolview 跳过 `needs_choice` 结果（只画一行核对态） | 极小 |
| 测试 | host spec：候选门控、同轮兄弟排除、`matterId` 续接（含改名、归档恢复）、`asNew` 新建、路由创建不受门控；client spec：`needs_choice` 不出卡；eval 新增「改口续接」与「拿不准必问」两例；prompt/schema 快照夹具随工具 schema 重生 | 中 |
| 合同 | `docs/contracts/product.md` P1 一句；就地更新多事项隔离 note（它拥有这个决定，不另建 note） | 小 |
| core | 仅 `snapshot.ts` 客厅分诊一句提示文案（已列在「提示」行）；域模型、`MatterRecord` 不加字段 | — |
| 数据模型 / 侧栏 | **不改** | — |

现有 eval `lobby-multi-matter-split-2` 夹具里没有存量事项，门控不触发，金标回放不受影响。

## 五、掂量过、本轮不采纳的方向

1. **「事」之上再加「版本链」（`threadId` + 侧栏折叠历史版本）**——这是我第一轮的提议。它要求数据模型加层、侧栏改造、每次改口仍新开会话，再用 UI 把它们拼回去；而且容易滑向[已否决的左栏树状结构](../../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)。改口留在同一会话里，侧栏天然一事一行，这一层就不需要了。
2. **把事项清单注入系统提示快照**——快照按会话冻结，清单会过期；改成每轮注入又常驻吃 token、破坏 KV 缓存。
3. **挂载 DSH 的 `tool-session-query` 让模型自己搜历史**——三条硬伤：① 上游明确 opt-in，挂上后每次请求都多 5 个工具 schema 与一段提示；② 它的跨会话授权只看 `cwd` 全等，而本仓所有席位与事项会话都开在同一个 `<deskDir>`，等于让普通会话无污点地读机密事项正文，绕开 Lite-IFC；③ 全文索引上游默认关闭，且 FTS5 `unicode61` 分词对连续中文基本无效（「聚会」搜不到「太太聚会改…」）。宿主侧 `ctx.sessionQuery` 留作将来事项数上百、标题与摘要不够用时的升级口。
4. **宿主按关键词 / 实体相似度自动合并**——「Party」陷阱说明启发式会合错；错合并会污染上下文、把污点带进不该去的事，代价远大于多问一句。
5. **每次改口新开会话 + 携带上一版结论的简报**——用户仍看到多张卡；上一版里的宾客、预算、偏好等细节会在摘要里丢失；会话变长本来就由 DSH compaction 承接。

## 六、风险与验证

- **模型不看清单就盲传 `asNew`**：渲染文案明确要求先比对；eval「改口续接」例以「事项数不增 + 调用带 `matterId`」为里程碑钉住。
- **多问一轮的延迟**：只在已有可比对事项、且标题不全等时多一次工具往返；一次交办多件新事时，同轮兄弟不进候选，首件之后不再被拦。
- **问得太勤**：eval「拿不准必问」只覆盖真歧义例（如「户外 Party 采购」）；明显改口例以「未调用 `ask_user_question`」为负里程碑。
- **真模型证据**：回放只能证明宿主分支，证明不了模型会选对；落地卡须带 `pnpm eval -- --mode live` 结果（缺 Key 即显式 SKIP，不算通过）。
- **落地前复核（2026-12-09）**：DSH 机制逐项核实与 S1–S4 测试矩阵见 [可行性复核与测试设计](feasibility-and-test-plan.md)。结论：可行，无需改 `vendor/dsh`、不加域字段；真实宿主探针已跑通 rename 调用链 / archive→reopen→reuse / 工具路径 / 脚本作答。该文另列出 6 个实施前要钉住的细节（`asNew` 与标题全等优先级、`matterId`+`asNew` 冲突、>30 天归档直传、rename 回写 accepted title、Lite-IFC 审批先于 gate、候选摘要可能把事项正文带回客厅）与 A9 replay 的动态 `matterId` 缺口。

## 七、Owner 裁决（2026-12-09）

用户授权本仓 Owner 判断，三项开放点如下定案：

1. **续接时改标题：改。** 带 `matterId` 且传入的 `title` 与现名不同，宿主经原生 `sessionController.rename` 同步会话与 `MatterRecord.title`，形如「太太的聚会（郊外 Camping）」——左栏一行就能看出现行方案，不必点进去。
2. **候选含近 30 天归档：含。** 续接已归档的事先走现有 `reopenMatter`（含原生会话反归档）。更早的归档不进清单，避免清单膨胀；需要时主人可从左栏「已归档」手动恢复。
3. **存量重复：不做迁移，不加归档工具。** 新规则上线后续接自然落到最新那张；旧卡由主人用现有行菜单「✓ 结案沉淀并归档」处理（归档自带记忆巩固）。给模型新增「归档事项」工具会扩大模型可执行的破坏面，与本诉求不成比例。

## 八、结论

根因是「立项时智能体看不见自己的台账 + 宿主只认标题全等」，不是缺少新的概念层。最小可落地解是**在 `cabinet_open_matter` 的工具结果里给出最新候选清单、允许按 `matterId` 续接 / `asNew` 新建、拿不准时用原生 `ask_user_question` 问一次**，配合交付物「已被取代」的既有契约与 DSH compaction 承接长会话。改动集中在 host 两个文件 + 提示文案（技能与 core 快照各一句）+ 一处客户端选择器，不动 core 域模型、数据模型与侧栏。落地卡见 [`261209-matter-revision-continuity`](../../settled_issues/261209-matter-revision-continuity.md)。
