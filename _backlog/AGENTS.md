# AGENTS.md —— `_backlog/` 门牌

> 根 [`AGENTS.md`](../AGENTS.md) 管全仓；本文件拥有**五道门、状态机、翻转守卫、审查记录与去向**。
> 模板、初始 frontmatter 与字段顺序在各 README；收件与写入时机在 [`notes/AGENTS.md`](../notes/AGENTS.md)。

## 这里有什么

问题卡 `issues/`（推敲 + 收口卡）、缺陷卡 `bugs/`、调研 `research/`、方法 `methods/`、对账账本 `ledgers/`、触发器账本 `triggers.md`、出口 `_archive/`（三层代谢宪章见 [`_archive/AGENTS.md`](_archive/AGENTS.md)）。

## 核心铁律

1. 卡上的状态、方案或建议不授予实施权限（唯一例外：修复就绪的缺陷卡；边界见 [bugs/README](bugs/README.md)）。
2. 没有用户点名，不从卡片清单自行开工。
3. **先立卡再动第一行源码**：凡多文件（`>= 3`）、跨模块或治理/收口类受托任务，首轮写入动作必须是先建或锁定本目录卡片与切片台账，再进入源码修改；结卡前由 Gate 15 机械校验台账全绿。
4. **推敲立项前先过 ADR 三步找法**：比较方案前先经 [`docs/README.md`](../docs/README.md) 顺读受影响域合同直链的 `notes/implemented/` 与 `notes/rejected/`（[`notes/rejected/AGENTS.md`](../notes/rejected/AGENTS.md)），并核对 [`triggers.md`](triggers.md) 与活跃 `notes/`（仓根 `.rgignore` 自动排除归档），确认不重踩已否决禁区或已满足重启条件。
5. **`vendor/dsh` 绝对只读铁律（最高宪章）**：任何缺陷或推敲卡均严禁提议或实施修改、打补丁或切分支改动 `vendor/dsh/`（遇上游限制只能做本仓适配绕行或停在 `等人拍板`）；任何钉位调整唯有人类维护者明确、确定性、显性化提出要求后，方可且仅可通过 `pnpm sync-dsh -- --tag <tag> --confirm-human-sync` 与上游同步。
6. **归档区禁手删卡、禁手改 `ledger.json`**：`_archive/` 的出树代谢一律先确保 `_archive/` 洁净已提交、再运行 `pnpm backlog:gc -- --apply`，查已出树旧卡走 `pnpm backlog:history <id>`；`suspended_*` 与 `notes/` 永不纳入 backlog GC（完整规矩与 Gate 15 守卫见 [`_archive/AGENTS.md`](_archive/AGENTS.md)）。

## 五道门（三轨保留自己的词）

| 门 | issue | bug | research 题 |
|---|---|---|---|
| 研究 | `推敲中` | `排查中` | `调研中` |
| 定性 / ready | `待落地` | `修复就绪` | `已定性` |
| 落地 | `待落地` 期间 | `修复落地` | 结论转卡 / note |
| 审查 / 验收 | `审查：` + `## 验收标准` | `## 修好定义` + 证据 + `审查：` | `> 结论：` + 证据评审 |
| 归档 | `已结` | `已修` / `待修` | 目录 + `> 归档：`（status 不变） |

侧态：`等人拍板`（只有用户能移动）、`叫停`（issue）、`待修`（bug）。最小链：

```text
issue:    推敲中 → 待落地 → 已结
bug:      排查中 → 修复就绪 → 修复落地 → 已修
research: 调研中 → 已定性
```

## 下一步

读 frontmatter `status`，做它指向的下一步；不要从正文重推流程。**`待落地` 是 ready，不是授权**；`修复就绪` 按缺陷修复通道（P1/P2 即授权，P0/例外走 `等人拍板`）。其余授权来自本轮请求或 [`notes/proposed/{class}/`](../notes/README.md) 卡。

**未决问题先 research。** 需要预研、调研或实验才能想清楚的问题，先走 [`research/`](research/README.md)；开题就给它一个活消费者（推敲中的卡、trigger 或方向判据）。吃透后在题名页 `> 产出的卡：` 显性 promote 成 issue（新开落地卡，或把那张推敲卡送入 `待落地`，并记好历史消费者），或按结论落别处，再进本页的门。见 [`README.md`](README.md#调研先行)。

- **`待落地`**：只用于 `毕业：做现在`；`## 验收标准` 非空 + `去向` 已选（值见下）+ 方案与取舍。`待落地` 覆盖整个落地期，不追「做到哪」；进度/证据住收口卡 `## 切片台账`。`以后做 / 不做 / 已在别处` 直接 `推敲中 → 已结`，不经过 `待落地`。
- **`修复就绪`**：根因有证据 + 修法选定 + 非空 `## 修好定义`；P1/P2 修复型 = 修复授权；P0 或触及 [例外面清单](bugs/README.md)（唯一正文）→ `等人拍板`。
- **`已定性`**：`> 结论：` 非空 + `> 产出的卡：` 已链 + 证据评审；最后一个活消费者离开 → 整目录归档。
- **`已结` / `已修`**：审查/跳过已记 + 业务验收（如需）+ 去向载体成立 + 归档同变更；永不重开（复发 = 引用旧卡的新卡）。

`可关闭：是` 只在归档同变更里翻；活跃卡保持 `可关闭：否`。沉默不翻转：只有用户答复移动 `等人拍板`，只有用户叫停/复活；状态行带 🔒 的触发只有用户能判。

## 收口即归档

**收口是完成的一部分，不是另一轮。** 以下触发都在发生的那次变更里做完，不等用户再点名；执行清单见 [`backlog-closeout`](../.agents/skills/backlog-closeout/SKILL.md)：

- **issue 落地**：出口守卫全部满足——`## 验收标准` 全部满足、切片台账已验收、业务验收（如需）、审查/跳过与 `去向` 已记且去向载体成立 → `已结` + `可关闭：是`，`git mv` 进 `_archive/settled_issues/`。支持它的 research 若因此失去最后一个活消费者，同变更整目录迁 `_archive/research/`。
- **bug 修好**：出口守卫全部满足——`## 修好定义` 满足、证据、业务验收（如需）、审查/跳过与 `去向` 已记 → `已修` → `git mv` 进 `_archive/fixed_bugs/`。共享机制的 bug 合成一组，由一次变更一起修、一起收；每张卡仍各带复现与修好定义（[`bug-to-fix`](methods/bug-to-fix.md) §2）。
- **research 失去最后一个活消费者**：同变更整目录迁 `_archive/research/`，status 保持 `已定性`，题名页改 `> 历史消费者：` 并补 `> 归档：YYYY-MM-DD`。
- **用户说「告一段落收口了」**：立刻扫活跃 issues / bugs / research 三份索引，把已落地、已修、无活消费者的按上面归档；只留真活卡并说明。

**完成判据**：活跃 `_backlog` 只剩活卡；活跃索引与目录双向一致；`pnpm verify` 过。设计理由见 [收口即完成](../notes/implemented/process/2026-12-25-backlog-closeout-is-part-of-done.md)。

## 审查

审查是守卫，不是状态。分三层：

| 层 | 规则 | 谁 |
|---|---|---|
| 机械 | `pnpm verify` / `pnpm test` / 适用冒烟；**不跳** | agent |
| 语义自审 | 跨面 / 持久决定 / 入口链 / 门禁与验收合同 / 文档合同 / 包公共行为 / P0-P1 → 必审；其余按风险 | agent |
| 用户验收 | 业务结果 / 产品口味 / 合规 / 阶段边界 → 请人；其余可跳 | 用户 |

记录写在状态行：`审查：agent — …` / `审查：user — …` / `审查：跳过 — 理由`。`跳过` 不写成 verified；note 的验证节只写实际跑过的检查 + 跳过理由/残余风险。

## 去向与归档

`去向` 在结论确定时写：issue 的 `待落地` 或 `推敲中 → 已结` 同一次改动，bug 的 `修复落地` 出口；值 = `implemented | proposed | rejected | deferred | none`。它决定结论住哪，不是授权。写入时机与对账见 [`notes/AGENTS.md`](../notes/AGENTS.md)：

**默认 `none`**（本地判据出处：[Note 收件去向默认 none 与 owner 优先](../notes/implemented/process/2026-11-30-note-intake-owner-first.md)）。note 是例外，不是收尾动作——默认 `none` 拦的是平庸重复的正面总结，**绝不拦具备持久防复犯价值的负知识**。出口先答一句「现有 note 是否已经拥有这个决定」：拥有就只链过去；部分重叠（含新实证证伪的备选）就就地更新那篇；都没有，才回到 [`notes/README.md`](../notes/README.md) § 何时写一条 note 的准入判据与 [`methods/issue-to-note.md`](methods/issue-to-note.md) 的负知识吐出检视。

- `implemented` → 结论进 note 并挂回所属活拥有者文档；`proposed` → 进 proposed 卡（**卡关闭 ≠ 批准**，毕业才写 implemented）；`rejected` → 仅防复犯价值（`推敲中 → 已结` 的 `不做 / 以后做 / 已在别处` 同样合法产出，须同步挂入所属活 `docs/` 合同页）；`deferred` → trigger/owner；`none` → 只链已有载体。
- **bug 卡默认 `none`**（出处同上）。缺陷的 why 住卡的 `## 根因` 与复现测试；只有修复暴露了持久权衡，或排查中实证证伪了一类诱人绕行，才写 `bug-fix` 或 `rejected` note。
- 交接期计划路径用 inline code（`` `notes/implemented/…` ``），关闭期改 live link；`待落地` 不提前写 implemented note。
- 卡 `git mv` 进 `_archive/`，出口值在这次改动里翻；卡与去向载体同变更。关闭条件见[入口 README](README.md#关闭条件)。
- 归档区遵循 L0 热窗 + L1 `_archive/ledger.json` + L2 Git 历史三层代谢（操作规程与禁令见 [`_archive/AGENTS.md`](_archive/AGENTS.md)，设计决策见 [Backlog 归档三层代谢](../notes/implemented/process/2026-12-13-backlog-archive-metabolism.md)）。
