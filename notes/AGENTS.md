# AGENTS.md —— Agent Notes 收件与写入

Agent Note **实际上就是代理写的 RFC**：持久的提案与决定记录，保存理由、备选、后果与**必须验证什么**——最后一项通常落在 `## Testing`。遵守 [`README.md`](README.md) 的格式与类目规则；本文件拥有 `notes/` 的**收件、写入时机与验证对账**。

[`proposed/`](proposed/AGENTS.md)、[`implemented/`](implemented/AGENTS.md)、[`rejected/`](rejected/AGENTS.md) 各自拥有生命周期宪章；[`archived/`](archived/AGENTS.md) 下的文件是冻结的历史快照：绝不编辑，也绝不当作现行权威。

## 每条新 note 都触发一次取代巡检与复活核销

动手写之前，先按三步找法（经 [`docs/README.md`](../docs/README.md) 顺读受影响域合同直链 → 扫 [`rejected/`](rejected/AGENTS.md) 目录与 [`_backlog/triggers.md`](../_backlog/triggers.md) → 默认范围搜活跃 `notes/`，仓根 `.rgignore` 已自动排除归档）确认是否已有 note 覆盖同一决定、机制或被否禁区，再按 [`agent-note-judgment`](../.agents/skills/agent-note-judgment/SKILL.md) 处理：

- **取代 `implemented/`**：在**同一次变更里**归档或删除被完全取代的旧 note 并修复全部活入链；部分取代保持两者活跃并互相链接。
- **过时 `proposed/`**：改判 `rejected/`（只改 `Status:` 与冻结正文）并在所属活 `docs/` 合同页挂短指针入链。
- **`rejected/` 复活 / 退役三态核销**（细则见 [`rejected/AGENTS.md`](rejected/AGENTS.md)）：
  - **全盘复活**：新 `implemented/` 吸收原动机、为何旧前提变化与新风险，**同变更删除旧 `rejected/`**，并同步把活 `docs/` 合同上的旧指针改成新 `implemented/` 链接（Gate 13 守断链）；
  - **部分轨复活**：保留旧 `rejected/` 仅收窄仍禁轨，与新 `implemented/` 双向互链，并同步更新活 `docs/` 合同边界；
  - **前提失效退役**：删除不再挡住任何可信错误的 `rejected/`，并摘除活 `docs/` 合同上的对应指针（Gate 13 守断链）。

## 收件

入口分两条（卡上 `去向` 值见 [`_backlog/AGENTS.md`](../_backlog/AGENTS.md)）：
1. **经 `待落地` 推进的 issue 卡与 `修复落地` 的 bug 卡**：在交付/关闭同变更按 `去向` 落位（`待落地` 期间只选载体、不提前写 `implemented` note）；
2. **直接走 `推敲中 → 已结` 的 `不做 / 以后做 / 已在别处` issue 卡**（不经 `待落地`）：只要方案被实证证伪或具备持久防复犯价值，即可直接落 `rejected/{class}/` 或就地补充所属 owner Note 的 `## Alternatives considered`（详情见 [`rejected/AGENTS.md`](rejected/AGENTS.md)）。

**默认是 `none`，note 是例外**（本地判据出处：[Note 收件去向默认 none 与 owner 优先](implemented/process/2026-11-30-note-intake-owner-first.md)）。出口先答「现有 note 是否已经拥有这个决定」：拥有就只链过去，部分重叠就就地更新那篇，都没有才回到准入判据（[`README.md`](README.md) § 何时写一条 note 的那一句）。`bug-fix` 尤其如此——缺陷的 why 住卡的根因与复现测试，只有修复暴露了持久权衡或实证证伪了一类诱人绕行时才写 note。零 note 是一次合法且常见的收尾。

## 按去向做

| 去向 | 写入时机 | 动作 |
|---|---|---|
| `implemented` | 交付 / 卡关闭同变更 | 写 `implemented/{class}/`；正文写成交付后的事实；挂回所属活拥有者文档（Gate 16）；对账验收与审查 |
| `proposed` | 卡关闭同变更 | 写 `proposed/{class}/`；**卡关闭 ≠ 批准**；毕业才写 implemented |
| `rejected` | 卡关闭同变更 | 仅防复犯价值；一行原因写进 `Status:` 并挂回所属活 `docs/` 合同页（Gate 16）；否则按 `none` |
| `deferred` | 不写 | 触发条件进 trigger / owner；卡关闭留指针 |
| `none` | 不写 | 链已有决定/合同；不复制 |

## 写入时机

- `待落地` 只选载体，不写 note；`implemented` 与交付/卡关闭同变更；`proposed` 与卡关闭同变更。
- `none` / `deferred` 不进本目录；`rejected` 只在还能阻止同一个可信错误时保留。
- `proposed` 毕业时把正文改写成交付后的事实；迁移计划、未来时态与剩余清单不留在 `implemented/`。

## 对账

- note 的 `## Testing` 只写现在时的事实与实际跑过的命令；卡上 `## 验收标准` / `## 修好定义` 与 `审查：` 对得上。
- `审查：跳过` 不写成 verified；`BLOCKED` 如实写阻断 + 原因。
- `等人拍板` 未答复：不写 implemented、不归档；`可关闭：是` 只在归档 + 去向载体成立时翻。

## 边界

- 留存判据、路径编码、类目、格式与归档规则 = [`README.md`](README.md)；四层生命周期宪章 = [`proposed/AGENTS.md`](proposed/AGENTS.md) · [`implemented/AGENTS.md`](implemented/AGENTS.md) · [`rejected/AGENTS.md`](rejected/AGENTS.md) · [`archived/AGENTS.md`](archived/AGENTS.md)。
- 不设索引/跟踪/进度/验收台账；不写流水账式事故 postmortem（若复盘提炼出持久权衡或防复犯规则，按 RFC 骨架写进 `implemented/bug-fix/` 或 `rejected/`）；不把计划写成事实。
- 证据台账属于 `_backlog` 的收口卡，不属于 note：note 记 **why**，卡记 **what ran**。
