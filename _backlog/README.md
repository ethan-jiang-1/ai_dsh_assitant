# _backlog · 问题、缺陷与调研目录

这里记录待推敲问题、本次不修的缺陷与调研依据。流程、五道门、收口触发与 `去向` 规则归 [`AGENTS.md`](AGENTS.md)；本文件拥有**入场票、关闭表、生命周期与目录约定**。

**backlog 与 notes 是两个下游**：work 留在 `_backlog/issues/` 收口卡（台账与验收证据），memory 仅在存在持久决策理由时进 [`notes/`](../notes/README.md) 或 [`triggers.md`](triggers.md)。**issue 不是 note**——路由见 [`methods/issue-to-note.md`](methods/issue-to-note.md)，默认 `none`。

## 入场票

**两轨共用一张入场票**：问题清楚（触发、期望结果、完成判据）+ 验收手段（issue 写 `## 验收标准`，bug 翻 `修复就绪` 前写五轴 `## 修好定义`）。缺半张就不算立起来；授权规则见 [`AGENTS.md`](AGENTS.md) 与 [`bugs/README.md`](bugs/README.md)。

## 调研先行

需要预研或实验才能想清楚的工作，先开 [`research/`](research/README.md) 并挂活消费者（推敲卡、trigger 或方向判据；无活消费者不可留在活跃区，Gate 15）。结论吃透后在 `> 产出的卡：` 显性 promote 成 issue，或按[关闭条件](#关闭条件)落别处。

## 导航

| 要做什么 | 入口 |
|---|---|
| 五道门、状态机、审查、收口与 `去向` | [`AGENTS.md`](AGENTS.md) |
| 活跃问题清单与模板 | [`issues/README.md`](issues/README.md) |
| 活跃缺陷清单、编号与模板 | [`bugs/README.md`](bugs/README.md) |
| 调研题与材料 | [`research/README.md`](research/README.md) |
| 本仓专有方法（`bug-to-fix` / `issue-to-note`） | [`methods/README.md`](methods/README.md) |
| 机械对账账本（错误类别 / 规则↔强制器） | [`ledgers/README.md`](ledgers/README.md) |
| 重议触发条件 | [`triggers.md`](triggers.md) |
| 归档热窗与冷史代谢 | [`_archive/README.md`](_archive/README.md) · [`_archive/AGENTS.md`](_archive/AGENTS.md) |

## 关闭条件

| 结论 | 关闭前留下什么 |
|---|---|
| 做 | `待落地`：`毕业：做现在` + 非空 `## 验收标准` + `去向` + 方案与真实比较；work 台账在收口卡；note 仅按准入写 |
| 以后做 | `去向：deferred`（或伴生证伪捷径的 `rejected`）；延后理由、重议条件与 `triggers.md` / owner |
| 不做 | `去向：rejected`（防复犯时落 `notes/rejected/{class}/` 并挂活 `docs/`）或 `none`；原因、范围与重启条件 |
| 已在别处 | `去向：none`，指向已有决定或现行合同 |

有结论的卡 `git mv` 进 [`_archive/settled_issues/`](_archive/settled_issues/README.md)（`status: 已结`）；本人叫停进 [`_archive/suspended_issues/`](_archive/suspended_issues/README.md)（`status: 叫停`）；缺陷归档进 [`_archive/fixed_bugs/`](_archive/fixed_bugs/README.md) 或 [`_archive/suspended_bugs/`](_archive/suspended_bugs/README.md)；研究题随最后一个活消费者迁 [`_archive/research/`](_archive/research/README.md)。卡与去向载体同变更落盘。

## 卡的生命周期

frontmatter `status` 是当前阶段唯一权威值；状态行镜像它并记录历史（结论、`去向：`、`审查：`、`毕业：` 闭集 `未定 | 做现在 | 以后做 | 不做 | 已在别处`）。各轨翻转表在 [`issues/README.md`](issues/README.md)、[`bugs/README.md`](bugs/README.md) 与 [`research/README.md`](research/README.md)。

`pnpm verify`（Gate 15）机械校验双向索引、frontmatter、滞留已结/可关闭卡、台账未竟项、research 活消费者、`Next BUG ID` 水位线与 `triggers.md` 活链；归档卡历史状态行不回填。

## 文件与目录

| 位置 | 放什么 | 文件约定 |
|---|---|---|
| [`issues/`](issues/README.md) | 活跃问题 | `YYMMDD-<slug>.md` |
| [`bugs/`](bugs/README.md) | 活跃缺陷 | `BUG-<编号>-<slug>.md`（十进制整数，无位数上限） |
| [`research/`](research/README.md) | 较长调研依据 | `YYMMDD-<slug>/` 目录，题名页带 `status`/`opened` |
| [`methods/`](methods/README.md) | 本仓专有方法 | `bug-to-fix.md`、`issue-to-note.md` |
| [`ledgers/`](ledgers/README.md) | 机械对账账本 | [错误类别](ledgers/mistake-classes.md) · [规则↔强制器](ledgers/rule-enforcement.md) |
| [`triggers.md`](triggers.md) | 重议条件索引 | 按表规则收录 |
| [`_archive/`](_archive/README.md) | 已离场归档 | L0 热窗 + L1 `ledger.json` + L2 Git 历史（`pnpm backlog:history <id>`） |

新文件 frontmatter 以各子 README 为准。状态行带 🔒 的触发仅本人可判。
