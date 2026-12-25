---
status: 已结
opened: 2026-12-25
---

# 收口即归档：把 backlog 卫生写进常驻规则

> 立卡：2026-12-25 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent — 语义自审通过；fresh-context 两轮复审意见均已落实：规则 13/14、收口节、skill 与 note 口径一致，无门禁词法变更、无开放项

**问题与期望结果：** 用户反复要提醒把已落地的 issue、修好的 bug、失去活消费者的 research 归档。现有规则只在收口时「同变更归档」，常驻规则没把收口写成完成定义的一部分，实际仍靠用户点名。期望：落地、修好，以及「告一段落收口了」都自动触发归档或清扫，不用用户再说。

**当前情况：** `_backlog/AGENTS.md` 有「归档同变更」，research README 有「最后一个活消费者离开即归档」，Gate 15 会拦已结滞留与无活消费者的活跃 research；但根 `AGENTS.md` 没有这条硬规则，也没有可执行的收口清单。「需要预研/调研/实验先走 research、吃透后显性 promote 成 issue」也还没有写进常驻入口。

**未决问题：** 无。

**下一步：** 按切片改常驻规则、`_backlog` 门牌/README、方法文档与技能，验证后本卡同变更归档。

**授权：** 用户 2026-12-25 本轮点名「那你就来处理吧，把它内化好」。

## 外部结果三要素

- **触发：** 一次交付落地或修好；用户说「告一段落收口了」；或出现需要预研、调研、实验的新问题。
- **用户得到：** 流程默认先 research 再显性 promote 成 issue；issue、bug 落地或修好后同变更自动退场，research 随最后活消费者走；用户不用再点名归档。
- **完成条件：** 根 `AGENTS.md` 第 13、14 条、`_backlog/AGENTS.md` 收口节与 `_backlog/README.md` 调研节落盘；`backlog-closeout` skill 生效；process note 入链；`pnpm verify` 17/17；本卡同变更归档。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `notes/implemented/process/` 与 `notes/rejected/process/`、`_backlog/triggers.md`。现有 note 分别拥有 backlog 归档代谢、note 准入、ADR 找法；没有 note 拥有「收口即完成、自动归档」。本卡以 `implemented` 写新 process note，并挂回 `_backlog/AGENTS.md`。`notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md` 否决的是 note 存在性门禁与配额归档，不触犯：本卡只改常驻流程与技能，不加那类门禁。

## 方案与取舍

- 常驻规则：根 `AGENTS.md` 新增第 13 条硬规则「调研先行」与第 14 条硬规则「收口即归档」，同步 `_backlog/ledgers/rule-enforcement.md` 的规则表。
- 入口：`_backlog/README.md` 新增「调研先行」节，`_backlog/AGENTS.md` 的「下一步」前补 pre-research 指针；research 吃透后按题名页「产出的卡」显性 promote 成 issue。
- 细则：`_backlog/AGENTS.md` 新增「收口即归档」一节（issue 落地、bug 成组修好、research 最后一个消费者离开、用户收口词四类触发）；`_backlog/README.md`、issues/bugs README 与 `methods/bug-to-fix.md` 补自动触发和成组收尾；`methods/issue-to-note.md` 补「issue 不是 note」。
- 可执行化：新增 `.agents/skills/backlog-closeout/SKILL.md` 收口清单；不改 Gate 13–16 门禁词法。
- 备选：只改 `_backlog/README.md` 一处——否决，不在常驻上下文，靠用户点名的问题不变；新增机械「已落地检测」门禁——否决，是否落地是语义判断，误报会逼迫假收口；另开一份收口报告台账——否决，第二份台账会漂移。
- 去向：`implemented`——新的 process note 记录这套规则的理由、备选与代价；note 与卡同变更落盘并入链。

## 验收标准

- [x] 根 `AGENTS.md` 第 13、14 条硬规则 + `_backlog/ledgers/rule-enforcement.md` 对应的十四条表行。
- [x] `_backlog/AGENTS.md`「收口即归档」四类触发与完成判据；README / issues / bugs / `bug-to-fix.md` 的触发说明一致。
- [x] `backlog-closeout` skill 可被发现，含 issue/bug/research/收口词与成组 bug 收尾步骤，并指向权威规则。
- [x] `notes/implemented/process/2026-12-25-backlog-closeout-is-part-of-done.md` 已写、`_backlog/AGENTS.md` 入链；`pnpm verify` 通过。
- [x] 本卡按同一变更归档进 `_archive/settled_issues/`，索引双向一致。

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S1 常驻规则与强制器账本 | 已验收 | 根 `AGENTS.md` 规则 13/14 + `_backlog/ledgers/rule-enforcement.md` 第 13–14 行；`pnpm rule:enforcement` 0 MUST HANDLE |
| S2 backlog 门牌、README 与 issue-to-note | 已验收 | `_backlog/AGENTS.md` 收口节、`_backlog/README.md`、issues/bugs README、`methods/bug-to-fix.md` §2、`methods/issue-to-note.md` |
| S3 bug 成组修、收尾方法、closeout 技能 | 已验收 | `.agents/skills/backlog-closeout/SKILL.md`；新技能已进入可用技能目录 |
| S4 process note 与入链 | 已验收 | `notes/implemented/process/2026-12-25-backlog-closeout-is-part-of-done.md`；`_backlog/AGENTS.md` 收口节入链；Gate 16 绿 |
| S5 verify、审查、同变更归档 | 已验收 | `pnpm verify` 17/17；`pnpm check:quick` 绿；`pnpm check` 1608/1611（3 条 60s 超时，单独重跑 3/3 绿）；本卡同变更归档 |

## 结论

「调研先行」与「收口即归档」已写进根规则 13、14 和 `_backlog/AGENTS.md` 收口节，并由 `backlog-closeout` skill 给出执行序；[process note](../../../notes/implemented/process/2026-12-25-backlog-closeout-is-part-of-done.md) 记下理由、备选与代价。没有新增门禁、也没有改 Gate 13–16 的词法。
