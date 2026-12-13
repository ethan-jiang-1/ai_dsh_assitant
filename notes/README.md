# Agent Notes（`notes/`）

> 本文件拥有 **留存判据、路径编码、类目、归档/删除规则与文件格式**。
> 收件与写入时机见 [`AGENTS.md`](AGENTS.md)；各生命周期宪章见 [`proposed/AGENTS.md`](proposed/AGENTS.md)、[`implemented/AGENTS.md`](implemented/AGENTS.md)、[`rejected/AGENTS.md`](rejected/AGENTS.md) 与冻结归档 [`archived/AGENTS.md`](archived/AGENTS.md)。
>
> 本目录体系整体照搬上游 `vendor/dsh/.agents/notes/`（同一套生命周期、类目、格式门禁与冻结归档）。采纳过程见 [Agent Note 体系采纳](implemented/process/2026-11-30-agent-note-system-adoption.md)；纯二层挂链、统一找法、负知识吐出与复活核销演进见 [ADR 脉络与 DSH-Native SSOT 闭环](implemented/process/2026-12-04-adr-lineage-dsh-native-ssot.md)。

## 这是什么

Agent Note 是**代理写的 RFC**：一条影响本仓的决定，连同它的理由、被否掉的备选、代价与验证义务。它记录代码、测试与现行文档都装不下的那部分——**为什么这样取舍、放弃了什么**。

## 布局与命名

每条 note 的两个轴都编码在**路径**里——`{lifecycle}/{class}/yyyy-mm-dd-topic.md`：

- **lifecycle**（顶层目录）是 note 的状态，状态变化时 note 在目录间移动：
  - **`proposed/`**——已成形、待评审的提案；尚未落地或只部分落地。
  - **`implemented/`**——决定已发布。文件记录决定了什么、否决了什么，并**与真实交付保持同步**：代码后来改了路径、包名或关键默认值时，note 在同一次变更里跟上（只改事实——路径、名称、结构——不改决定本身）。见 [`implemented/AGENTS.md`](implemented/AGENTS.md)。
  - **`rejected/`**——提案被认真考虑后否决。只在它还能挡住一个诱人的具体错误时保留，否则删除。
- **class**（内层目录）是决定的**种类**，取值是封闭集合（见下）。文件名里的日期取该主题**首次被提出**的日期。

note 之间的交叉引用用相对 Markdown 链接（`[主题](implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md)`），绝不写裸编号或散文指代——这样它们可被机械校验，且能随目录移动存活。

活跃生命周期树就是工作清单：浏览 lifecycle/class 目录，或全仓搜索。**禁止新增中心化 `INDEX.md`**：它重复路径元数据，还让无关的 note 变更争抢同一个文件。扁平布局与子目录拆分阈值见 [扁平笔记树与子目录阈值](implemented/architecture/2026-11-30-flat-note-tree-and-subdirectory-threshold.md)。

## 类目

每条 note 属于下列封闭集合中的一个类目；`checks/gates/notes.ts` 拒绝集合外的目录。新增类目要同时改代码里的集合与本表。

| 类目 | 覆盖什么 |
|---|---|
| `feature` | 新的用户可见或模型可见能力——即使实现里顺手改了结构。 |
| `bug-fix` | 修复缺陷，或补上事后复盘暴露的窟窿——即使修法很大。 |
| `simplification` | 移除代码、行为或表面积，不新增能力。 |
| `architecture` | 关于**已发布源码**的结构决定——包之间如何关联、运行时词汇是什么；可观察行为不变。 |
| `process` | 围绕代码的**工具、政策或工作流**——门禁、包管理器、vendoring、文档体系、构建与发布，不是运行时行为。 |
| `testing` | 测试基础设施、金样、回放与行为评测。 |

`architecture` 与 `process` 的分界线：**architecture** 讲我们发布的源码；**process** 讲围绕它的工具与工作流。（故意没有 `refactor`——它与 `simplification` 重叠，而后者的判别条件「可观察行为是否改变」已经覆盖了它。）

## 何时写一条 note

**唯一判据是他证的。** 只在**代码、测试与现行文档都解释不了的持久决策理由**上，在同一次变更里新增或更新 Agent Note。这条判据问的是「仓库里别处能不能解释」，不是「这份文档该长什么样」——任何只看文档自身形状就能满足的条件都不能当门槛。实质性的未来工作从 `proposed/` 开始；已经做出的决定从 `implemented/` 开始；class 按**改了什么**选，见[类目](#类目)。

**更新优先于新建。** 已经拥有该决定的 note，就地更新即满足这条判据；**不要新开一条重复的**。机械性改动或局部改动（含本地 UI 呈现与交互调整）豁免。note 永远不被编辑成**另一个决定**：要推翻就用新 note 取代它，并把两者互相链接——除非旧 note 满足下面的合并规则。**为了让 note 跟上已经交付的事实而编辑它，是被要求而非被禁止**：事实层怎么改准见 [`implemented/AGENTS.md`](implemented/AGENTS.md)。

**完全取代才可合并。** 一条已落地 note 被完全取代时，可以并入当前权威 note 并删除。删除前，权威 note 必须保住每一条**独有理由、备选、后果、验证义务与具名覆盖缺口**；修好每一处入链；并在同一变更里删掉旧文件。部分取代不算：两者互相链接保留，并更新仍然现行的事实。合并不得把旧 note 改写成它的反面，也不得把 git 历史当作理由的唯一副本。

**feature 的移除要负向证明。** 一条 feature-addition note 只有在功能从**生产代码、配置、schema、持久或线缆格式、迁移与兼容行为里全部消失**，且没有现行文档把它描述为可用、没有测试把它当作受支持行为时，才能被后续的移除 note 吸收。移除方必须保住原始动机、它为什么不再成立、完全移除之外的备选、放弃的能力、重新引入的条件，以及「完全不存在」的验证。移除一种传输、默认值、实现或呈现是**部分取代**；任何仍然存活的持久数据或兼容处理也是。只验证已删除行为的旧清单与测试，不是现行的验证证据。

### 本地层：写到哪儿（不是判据）

上面那条判据只回答「要不要写」。**写完放哪儿由本仓分层决定**——下表是路由，不是准入门槛；把它读成「这类内容不值得记」是误读。

| 内容 | 家 |
|---|---|
| 缺陷、复现、修复授权 | `_backlog/bugs/` |
| 验收标准、切片流水、跑数、提交 SHA、截图路径、盲审裁决 | `_backlog` 收口卡与 `docs/testing.md` |
| 现在是什么（契约、预设、数据布局、门禁清单）与操作步骤 | `docs/`——具体归属见 [`docs/AGENTS.md`](../docs/AGENTS.md) 的「一层一个家」 |
| 一次性调研、延后与触发条件 | `_backlog/research/` · `_backlog/triggers.md` |
| 纯本地 UI 调整、改名、格式化、依赖小版本 | 不写（改动本身即是记录；与上文的豁免是同一件事） |

### 怎么放（判断顺序）

1. **先过判据**——过不了就不写。
2. **再定 lifecycle**——已发布的决定 → `implemented/`；未落地 → `proposed/`；被认真考虑后否决 → `rejected/`。`archived/` 不是第四个状态，只是 `implemented/` 的冻结终点。
3. **最后定 class**——按改了什么判，不按怎么实现的判：对照上面的[类目](#类目)表。
4. **判不准时的先后**：先问「可观察行为变了吗」——**没变**，在 `architecture`（已发布源码的结构与运行时词汇）与 `process`（围绕代码的工具、政策、文档、构建与发布）之间选；**变了**，只移除能力或表面积选 `simplification`，修缺陷或堵复盘窟窿选 `bug-fix`，新增用户或模型可见能力选 `feature`（测试基建/金样/评测归 `testing`）。
5. **收尾做取代巡检**——已有 note 拥有这个决定就就地更新；被完全取代的旧 note 在同一次变更里归档或删除。

### 本地判据必须带出处

本条以上的准入判据只有一条。本仓**允许**加本地判据（例如「bug 卡默认不写 note」「卡去向默认 `none`」，现行出处为 [Note 收件去向默认 none 与 owner 优先](implemented/process/2026-11-30-note-intake-owner-first.md)），但每一条都必须写明**谁的决定、在哪篇 note**；指不到出处的，按 [`docs/AGENTS.md`](../docs/AGENTS.md) 的 slop 清单处理。把本仓旧习惯写成判据、再借「照搬上游」的名义混进规则，是这套体系最典型的腐化形态——它会被后续引用变成事实上的合同。

## 归档与删除

**先判删除，再判归档。** 纯属局部 UI 调整或纯机械改动的 `implemented` note 直接**删除**，并在同一次变更里修好或移除入链。局部修 bug、性能改动、新能力，或任何有实质内容的行为/所有权决定，不因「实现很小」而够格删除。

其余 `implemented` note 只在**决定已完成、其理由不太可能再指导未来工作、但记录仍有历史价值**时归档。下列任一仍有用时保持活跃：备选方案、所有权边界、负向保证、持久或线缆语义、安全规则、复现条件。

绝不归档 `proposed/`：过时的提案走 `rejected/`。`rejected` 只在还能阻止一个可信错误时保留，否则删除。

判据按**未来决策价值**，不按字数、年龄或配额；细调用 [`agent-note-judgment`](../.agents/skills/agent-note-judgment/SKILL.md) 标尺。归档的完整动作见 [`archived/AGENTS.md`](archived/AGENTS.md)。

## 文件格式

活跃 note 一律使用同一种格式，由门禁 16（`checks/gates/notes.ts`）机械校验——同时校验 `implemented/` 正文引用与计划体行内词、按类目分层的活拥有者入链、ADR 找法基线（`.rgignore` / 四层宪章 / 6 处入口指针）及非 Markdown 文件里的 `notes/` 死指针。归档 note 保留封存时的格式，外加归档日期行。

### 头部块

每条活跃 note 的前四行精确为：

```markdown
# Agent Note: <title>

Status: <status>

```

`Status:` 只有三种形式，且必须与所在生命周期目录一致（门禁交叉校验）：

- `Status: proposed`
- `Status: implemented`
- `Status: rejected — <一句话原因>`

状态行不带日期、不带括号补充：日期在文件名里，其余在 git 里；「以修正后的形式通过」属于正文内容，写在决定处。只有 `rejected` 的状态行带内容，因为读者来就是看那句否决理由的。

### 正文本体

每条活跃 note 的正文以 `## Problem` 开头——动机，要能脱离解决方案单独读懂。之后按生命周期取骨架；**复现段的名称是固定的**，真正专属于该主题的技术小节（包拓扑、线缆契约、数据结构、负知识）自由发挥，夹在必需段之间。

#### `proposed/`

```markdown
## Problem
## Proposal
…专属小节…
## Alternatives considered
## Acceptance criteria
## Risks
```

`## Proposal` 是打算做的事，允许用将来时——计划、迁移步骤与未决问题在未落地前都属于这里。`## Acceptance criteria` 说明什么可观察状态算完成。`## Risks` 既覆盖可能出什么岔子，也覆盖这次改动明知要放弃什么。

#### `implemented/`

```markdown
## Problem
## Decision
…专属小节…
## Alternatives considered
## Consequences
```

`## Decision` 用现在时描述**已发布的现实**，整个文件按 [`implemented/AGENTS.md`](implemented/AGENTS.md) 与其保持一致。`## Consequences` 记录这次取舍**付出了什么、换来了什么**。提案期的标题在 `implemented/` 里是 spec 腔，门禁直接拒绝：`## Proposal`、`## Plan`、`## Migration plan`、`## Acceptance criteria` 及其对应的中文标题（`## 提案`、`## 计划`、`## 迁移计划`、`## 验收标准`）都不得出现。`## Testing`、`## Deferred`、`## Related` 允许，前提是陈述现在时的事实。

### 正文里的仓内引用（`implemented/` 硬校验）

`implemented/` 是现在时，所以它引用的东西必须现在存在。门禁 16 对 `implemented/` 正文做两项检查；`proposed/` 允许引用还没建的文件，`rejected/` 与 `archived/` 是冻结快照，三者都不查：

- **反引号里的仓内路径与相对链接必须解析**——相对仓根，或相对两个包根（`src/` · `packs/` · `presets/` 这类包内路径）。fenced 代码块除外：那里是命令与样例，不是断言。
- **不得指向会搬家的层里的文件**——`_backlog/` 的四个会归档的子树（`issues/` · `bugs/` · `research/` · `_archive/`）、`notes/proposed/`、`notes/archived/{class}/`。这几处会被移动：收口卡归档进 `_backlog/_archive/`、提案毕业、note 封存；任何一处移动都会让现态 note 的链接变成死指针，而没人会回来修。点名层本身可以（它们是这条规则的词汇），指到层里的某个文件不行；各层的门牌（如 `_backlog/AGENTS.md`）与方法文档是稳定契约，不在此列——`_backlog/_archive/AGENTS.md`、`_backlog/_archive/ledger.json`、`notes/archived/AGENTS.md` 与 `notes/archived/manifest.json` 同理。

`docs/` 的同类检查住在门禁 13；note 正文此前不在任何门禁的作用域里——「与交付保持一致」因此只是义务。这一条把它的一半变成红灯：**路径与链接由门禁记着，语义仍由 [`implemented/AGENTS.md`](implemented/AGENTS.md) 的判据与人读负责**。

一条被删除的构件不写路径，写理由：路径消失后它只会骗下一个读者，而名字在 git 里。

#### `rejected/`

rejected note **保留它提出时的提案小节**（含 `## Acceptance criteria` 或 `## Plan`），不随日常代码重构刷新正文，裁决写在 `Status:` 行，强烈建议在正文补明可观察的 `## 重启条件`。格式门禁只检查头部块、`## Problem` 开头、`## Proposal` 与 `## Alternatives considered`；入链门禁要求其至少由一份活 `docs/` 域文档原地挂出。仅在发生**部分 / 条件轨复活**时按 [`rejected/AGENTS.md`](rejected/AGENTS.md) 收窄 `Status:` 与剩余禁区并与新 `implemented/` 互链；全盘复活或前提失效则删除并同变更同步合同指针。

### `## Alternatives considered`——强制

每条 note 都带 `## Alternatives considered` 小节：列出每一项真正的备选以及它为什么输了，每个备选一段粗体引导，或有争议的用 `### 为什么不选 <X>？` 子节。**不记录被它击败了什么，就是邀请重新论证**——而这正是 Agent Note 要防的失败。

备选**只记录，不发明**。旧 note 若备选确实无法从记录中重建，就在该位置写一行诚实的「备选不可重建」说明；不要把事后想到的选项冒充成当时的考虑。

### 生命周期之间移动

在生命周期目录之间移动文件，意味着在同一次变更里改 `Status:` 行、同步活拥有者入链，并重新满足目标目录的骨架——否则门禁直接失败。具体地：`proposed/` → `implemented/` 要把 `## Proposal` 改写成现在时的 `## Decision`，清除提案期标题与行内计划体词，并把 `## Acceptance criteria` 与 `## Risks` 折进 `## Consequences`（或折进现在时的 `## Testing`），把计划换成已交付的事实；`proposed/` → `rejected/` 往状态行补一句话否决原因、在正文保留或补充重启条件，并在所属活 `docs/` 域文档挂出短指针（详见 [`rejected/AGENTS.md`](rejected/AGENTS.md)）。

## 单一语言（与上游的唯一结构性差异）

本仓的 note **只有中文一种**：机器可校验的头部 token（`# Agent Note: `、`Status: …`）与固定小节名（`## Problem`、`## Decision`、`## Alternatives considered`、`## Consequences`）保持英文原样，正文用中文——这也是上游 `.zh.md` 对照文件本来的做法。

上游的 note 是 en/zh 双语对，外加一份 `.i18n.yaml` 逐节哈希一致性记录。那层机制服务「同一批文档要同时发行中英两个市场」；本仓的产品与维护者都只有中文读者，双语层只会把每次编辑变成一次配对操作、把文件数翻三倍而无人受益。因此 `checks/gates/notes.ts` **拒绝** `.zh.md` 与 `.i18n.yaml`，也拒绝生命周期目录里的任何非 note 杂散文件——半采纳的双语层比不采纳更糟。

重新引入的条件：本仓开始对外发布英文文档。届时按上游 `docs/i18n/README.md` 整体照搬，不要自创变体。
