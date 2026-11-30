# AGENTS.md —— Agent Notes 收件与写入

Agent Note **实际上就是代理写的 RFC**：持久的提案与决定记录，保存理由、备选、后果与**必须验证什么**——最后一项通常落在 `## Testing`。遵守 [`README.md`](README.md) 的格式与类目规则；本文件拥有 `notes/` 的**收件、写入时机与验证对账**。

[`archived/`](archived/AGENTS.md) 下的文件是冻结的历史快照：绝不编辑，也绝不当作现行权威。

## 每条新 note 都触发一次取代巡检

动手写之前，先在活跃树里搜是否已有 note 覆盖同一个决定、机制或被否的备选，按 [`agent-note-judgment`](../.agents/skills/agent-note-judgment/SKILL.md) 判定完全取代还是部分取代：**在同一次变更里**归档全部符合条件的 `implemented` note；部分取代保持两者活跃并互相链接；过时的提案改判 `rejected`；不再能挡住可信错误的 `rejected` 直接删除。

## 收件

只从 `_backlog` 的 `待落地` issue 卡或 `修复落地` bug 卡进来；卡上 `去向` 已选（值见 [`_backlog/AGENTS.md`](../_backlog/AGENTS.md)）。`待落地` 不写 note；issue 卡没有 `待落地` 不在这里写 note；bug 卡在 `修复落地` 出口按去向处理。

**默认是 `none`，note 是例外。** 出口先答「现有 note 是否已经拥有这个决定」：拥有就只链过去，部分重叠就就地更新那篇，都没有才回到准入判据（[`README.md`](README.md) § 何时写一条 note 的那一句）。`bug-fix` 尤其如此——缺陷的 why 住卡的根因与复现测试，只有修复暴露了持久权衡才写 note。零 note 是一次合法且常见的收尾。

## 按去向做

| 去向 | 写入时机 | 动作 |
|---|---|---|
| `implemented` | 交付 / 卡关闭同变更 | 写 `implemented/{class}/`；正文写成交付后的事实；对账验收与审查 |
| `proposed` | 卡关闭同变更 | 写 `proposed/{class}/`；**卡关闭 ≠ 批准**；毕业才写 implemented |
| `rejected` | 卡关闭同变更 | 仅防复犯价值；一行原因写进 `Status:`；否则按 `none` |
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

- 留存判据、路径编码、类目、格式与归档规则 = [`README.md`](README.md)；`implemented/` 维护义务 = [`implemented/AGENTS.md`](implemented/AGENTS.md)；冻结归档动作 = [`archived/AGENTS.md`](archived/AGENTS.md)。
- 不设索引/跟踪/进度/验收台账；不写 postmortem；不把计划写成事实。
- 证据台账属于 `_backlog` 的收口卡，不属于 note：note 记 **why**，卡记 **what ran**。
