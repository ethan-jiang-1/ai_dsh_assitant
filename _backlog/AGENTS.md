# AGENTS.md —— `_backlog/` 门牌

> 根 [`AGENTS.md`](../AGENTS.md) 管全仓；本文件拥有**五道门、状态机、翻转守卫、审查记录、收口即归档与 `去向`**。
> 目录、入场票、关闭表与模板见 [`README.md`](README.md) 及各子 README；收件与写入时机见 [`notes/AGENTS.md`](../notes/AGENTS.md)。

## 这里有什么

`issues/`（推敲与收口卡）· `bugs/`（缺陷卡）· `research/`（调研题）· `methods/`（本仓两篇专有方法）· `ledgers/`（机械对账账本）· `triggers.md`（重议触发器）· `_archive/`（三层代谢出口，见 [`_archive/AGENTS.md`](_archive/AGENTS.md)）。

## 核心铁律

1. 卡片状态、方案或建议不授予实施权限（唯一例外：`修复就绪` 的 P1/P2 缺陷卡；见 [`bugs/README.md`](bugs/README.md)）。
2. 没有用户点名，不从清单自行开工。
3. **先立卡再改源码**：跨面、治理收口或预计改 `>= 3` 个文件时，先建/锁本目录卡片与 `## 切片台账`（纯声明数据编辑走 `pnpm cabinet:validate` 免立卡）。
4. **推敲前过 ADR 三步找法**：顺读受影响域 `docs/` 直链的 `notes/implemented/` 与 `notes/rejected/`（[`notes/rejected/AGENTS.md`](../notes/rejected/AGENTS.md)），核对 [`triggers.md`](triggers.md) 与活跃 `notes/`（`.rgignore` 自动排除归档）。
5. **`vendor/dsh` 只读**：严禁在卡片中提议或实施修改/打补丁/切分支；钉位同步仅人类显性要求时走 `pnpm sync-dsh -- --tag <tag> --confirm-human-sync`。
6. **归档区禁手删卡、禁手改 `ledger.json`**：出树代谢走 `pnpm backlog:gc -- --apply`，查冷史走 `pnpm backlog:history <id>`（`suspended_*` 与 `notes/` 豁免；详见 [`_archive/AGENTS.md`](_archive/AGENTS.md) 与 [三层代谢决策](../notes/implemented/process/2026-12-13-backlog-archive-metabolism.md)）。

## 五道门（三轨共用结构）

| 门 | issue | bug | research 题 |
|---|---|---|---|
| 研究 | `推敲中` | `排查中` | `调研中` |
| 定性 / ready | `待落地` | `修复就绪` | `已定性` |
| 落地 | `待落地` 期间 | `修复落地` | 结论转卡 / note |
| 审查 / 验收 | `审查：` + `## 验收标准` | `## 修好定义` + 证据 + `审查：` | `> 结论：` + 证据评审 |
| 归档 | `已结` | `已修` / `待修` | 目录 + `> 归档：`（status 不变） |

侧态：`等人拍板`（仅本人可移）、`叫停`（issue）、`待修`（bug）。最小链：`issue: 推敲中 → 待落地 → 已结`；`bug: 排查中 → 修复就绪 → 修复落地 → 已修`；`research: 调研中 → 已定性`。

## 翻转与下一步

读 frontmatter `status` 执行下一步；**沉默不翻转**，出口值与 `可关闭：是` 仅在归档同变更翻动，带 🔒 的触发仅本人可判。

- **`待落地`**：仅 `毕业：做现在`，须有非空 `## 验收标准`、`去向` 与方案取舍；它不是授权，进度/证据住收口卡 `## 切片台账`。`以后做 / 不做 / 已在别处` 直接 `推敲中 → 已结`。
- **`修复就绪`**：根因有证据 + 修法已选 + 非空五轴 `## 修好定义`；P1/P2 自授权，P0 或触及[例外面清单](bugs/README.md) → `等人拍板`。
- **`已定性`**：`> 结论：` 与 `> 产出的卡：` 已填；未决问题先开 `research/` 并挂活消费者（见 [`README.md`](README.md#调研先行)）。
- **`已结` / `已修`**：出口守卫满足 + 归档同变更；永不重开（复发 = 引用旧卡的新卡）。

## 收口即归档

**收口是完成的一部分**（决策见 [收口即完成](../notes/implemented/process/2026-12-25-backlog-closeout-is-part-of-done.md)，执行清单见 [`backlog-closeout`](../.agents/skills/backlog-closeout/SKILL.md)）：

- **issue 落地**：`## 验收标准`、台账、业务验收（如需）、`审查：` 与 `去向` 载体均满足 → `已结` + `可关闭：是` → `git mv` 进 `_archive/settled_issues/`。
- **bug 修好**：`## 修好定义`、证据、业务验收（如需）、`审查：` 与 `去向` 已记 → `已修` → `git mv` 进 `_archive/fixed_bugs/`。同机制缺陷成组修、成组收（[`bug-to-fix`](methods/bug-to-fix.md) §2）。
- **research 失去最后一个活消费者**：同变更整目录迁 `_archive/research/`，`status` 保持 `已定性`，改 `> 历史消费者：` 并补 `> 归档：YYYY-MM-DD`。
- **用户说「告一段落收口了」**：扫活跃三份索引，归档已结/已修/无活消费者项，只留真活卡。

## 审查

| 层 | 规则 | 谁 |
|---|---|---|
| 机械 | `pnpm verify` / `pnpm test` / 适用冒烟；**不跳** | agent |
| 语义自审 | 跨面 / 持久决定 / 入口链 / 门禁与验收合同 / 文档合同 / 包公共行为 / P0–P1 必审 | agent |
| 用户验收 | 业务结果 / 产品口味 / 合规 / 阶段边界请人；其余可跳 | 用户 |

状态行记 `审查：agent — …` / `审查：user — …` / `审查：跳过 — 理由`（`跳过` 不写成 verified）。

## 去向与归档

结论确定时在状态行记 `去向：implemented | proposed | rejected | deferred | none`（判据见 [Note 收件去向默认 none 与 owner 优先](../notes/implemented/process/2026-11-30-note-intake-owner-first.md) 与 [`methods/issue-to-note.md`](methods/issue-to-note.md)，写入时机见 [`notes/AGENTS.md`](../notes/AGENTS.md)）。

- **默认 `none`**：先问「现有 note 是否已拥有此决定」；拥有只链过去，部分重叠就地更新，都没有且符合 [`notes/README.md`](../notes/README.md) 准入才新建。默认 `none` 拦平庸正面总结，**不拦防复犯负知识**。
- `implemented` → 挂回活拥有者文档；`proposed` → 授权提案卡（关闭 ≠ 批准）；`rejected` → 仅持久防复犯价值（`推敲中 → 已结` 可直落并挂回活 `docs/`）；`deferred` → `triggers.md` / owner。
- **bug 卡默认 `none`**：why 住 `## 根因` 与回归测试，仅持久权衡或证伪诱人绕行时落 `bug-fix` / `rejected`。
- 交接期计划路径用 inline code，`待落地` 不提前写 `implemented` note；关闭时改活链并随 `git mv` 同变更落盘。关闭条件见 [`README.md`](README.md#关闭条件)。
