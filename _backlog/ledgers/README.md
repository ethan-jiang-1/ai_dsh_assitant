# ledgers/ · 机械对账的活账本

这里放**能被一条命令复算的账本**：把散落在缺陷卡、规则文档里的同一件事收拢成一张表，并配一个审计命令。它不是卡、不设生命周期、没有 frontmatter 与 `status`——账本只有「现在数得出来吗」，没有「做没做完」。

## 现在有哪两本

| 账本 | 记什么 | 对账命令 |
|---|---|---|
| [错误类别注册表](mistake-classes.md) | 错误类别 M1–M12：历史计数、当前最高强制层、已知缺口、第 3 次出现的熔断阈值 | `pnpm mistake:classes`（`--recount` 用取证的关键词规则复算七轮窗口） |
| [规则↔强制器对照表](rule-enforcement.md) | 逐条标出规则的强制手段与已知缺口；「无强制且已翻车」行由脚本报为 MUST HANDLE（当前计数以 `pnpm rule:enforcement` 实跑为准） | `pnpm rule:enforcement` |

两本账本都由 [261223 错误类别注册表与类级棘轮](../_archive/settled_issues/261223-mistake-class-registry-and-fix-discipline.md) 收口卡产出；决策理由住 [错误类别注册表与类级棘轮](../../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md)。

## 三条约定

1. **账本不是门禁。** `pnpm verify` 不读这里——Gate 13–16 的词法扩容已冻结，且七轮取证证明门禁对产品缺陷的发现率是 0%。审计只在有人跑命令时发生；命令的退出码才是信号（`mistake:classes` 在账本与磁盘不一致时退 1；`rule:enforcement` 在有 MUST HANDLE 时退 1）。
2. **数字必须复算得出来。** 表里的计数、来源分布、缺口每一项都要能被命令或分析材料复现；改数字先跑命令。量不了的就写「未测」，不写估计。
3. **账本不带状态。** 不写 `status:`、不写「已完成 / 待推进」；「该不该升维 / 该不该删」是架构与产品判断，留在卡与决定 note 里。

## 怎么加一本新账本

先答：它是不是**机械对账**的活账本（能被一条命令复算）？是才放这里；一次性调研放 [research/](../research/README.md)，要流程跟进的问题放 [issues/](../issues/README.md)，缺陷放 [bugs/](../bugs/README.md)。

加的时候三处同改：新建 `ledgers/<slug>.md`、在本页的表中加一行、在 [`_backlog/README.md`](../README.md) 的目录表里加一行；同时给出对账命令（住 `tools/maintenance/`）与它的退出码含义。没有对账命令的表不是账本——那只是一份说法。

## 相关

- 推进流程与目录约定：[`_backlog/README.md`](../README.md)
- 触发条件：`_backlog/triggers.md`
- 证据与复算命令：[逃逸率取证与错误类别归并](../_archive/research/261223-escape-rate-and-mistake-classes/261223-escape-rate-forensics.md)
