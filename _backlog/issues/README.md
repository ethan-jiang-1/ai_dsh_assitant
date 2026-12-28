# issues/ · 还没结束的问题

一文件一张卡；缺陷记在 [`../bugs/README.md`](../bugs/README.md)。流程与收口守卫归 [`../AGENTS.md`](../AGENTS.md)，入场票与关闭表归 [`../README.md`](../README.md)。

## 活跃清单

| 卡 | 类型 | 状态 | 一句话 |
|---|---|---|---|
| [261228-what-and-eval-round2-structural-overhaul.md](261228-what-and-eval-round2-structural-overhaul.md) | Task | 待落地 | `06-what-and-eval-not-how` 第二轮剥洋葱 `/goal` 总纲：Wave A–E 消灭结构性造错机、补真接缝与 `<2s` 红绿环、去戏台评测、清理 Agent 工作流税（Q1–Q6 已确认） |

已结卡见 [settled_issues](../_archive/settled_issues/README.md)。

## 写一张卡

文件名 `YYMMDD-<slug>.md`。新卡可写 `Feature` / `Task` / `未定`（旧卡不回填）。决定做的事项在 `待落地` 前必须补齐非空 `## 验收标准`（通用验收与测试写法配合全局 `tdd` 技能）。

```markdown
---
status: 推敲中
opened: YYYY-MM-DD
---

# 推敲：<标题>

> 立卡：YYYY-MM-DD ｜ 状态：推敲中 ｜ 类型：未定 ｜ 可关闭：否 ｜ 毕业：未定

**问题与期望结果：** 什么情况引出问题，用户应得到什么，怎么算完成。
**当前情况：** 已经确定什么。
**未决问题：** 还缺什么事实或选择。
**下一步：** 谁来做什么，或等待什么具体条件。

## 已知与未决

- 历史 ADR 与否决边界核对：已查受影响域 `docs/` 直链、`notes/rejected/` 与 `_backlog/triggers.md`。

## 方案与取舍

## 关闭条件
```

`待落地` 头部形状（`去向` 与写入时机见 [`../AGENTS.md`](../AGENTS.md) 与 [`notes/AGENTS.md`](../../notes/AGENTS.md)）：

```markdown
> 立卡：YYYY-MM-DD ｜ 状态：待落地 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：否
```

## 收口卡

`待落地` 卡的 work 台账（不是新卡型，也不新增 `落地中`/`待复核` 状态）：打头写 `## 外部结果三要素`（触发 / 用户得到 / 完成条件），切片推进与证据住 `## 切片台账`（片 × 状态 × 证据表），开放项住 `## 仍未取`。规格卡与 proposed 卡只链到本卡，不复制台账。先例：[261127 V2 切代总收口卡](../_archive/settled_issues/261127-v2-cabinet-epoch-cutover-plan.md)。

## 评审卡

重大路线裁决前的分角色评审台（不是新卡型）：意见追加在「评审记录」节，K 表「现状」列翻 `已证 / 证伪 / 维持`；不承载实施，验收＝评审收敛 + 路线裁决。

## 关闭或叫停

按 [`../AGENTS.md`](../AGENTS.md#收口即归档) 与 [`../README.md`](../README.md#关闭条件) 同变更归档（修相对链接并更新两边索引）：

- 有结论：`git mv` 进 [`settled_issues`](../_archive/settled_issues/README.md)，`status: 已结`，`可关闭：是`，状态行补结论、审查与去向。
- 本人叫停、无结论：`git mv` 进 [`suspended_issues`](../_archive/suspended_issues/README.md)，`status: 叫停`。

## 状态怎么翻

| From | 守卫 | To | 谁 |
|---|---|---|---|
| （开卡） | 确认是问题、选对目录 | 推敲中 | agent |
| 推敲中 | 下一步是本人的选择 | 等人拍板 | agent（仅本人可判时 🔒） |
| 等人拍板 | 本人明确答复 | 回等待前状态，或出口 | 仅本人 |
| 推敲中 | `毕业：做现在` + 非空 `## 验收标准` + `去向` + 方案与取舍（**不是授权**） | 待落地 | agent |
| 推敲中 | 结论＝以后做 / 不做 / 已在别处：`去向` 已记 | 已结（归档） | agent |
| 待落地 | 方案/前提被证伪 | 推敲中（证据留卡） | agent |
| 待落地 | 审查/跳过 + 业务验收（如需）+ 去向载体成立 + `可关闭：是` | 已结（归档） | agent |
| 待落地 | 下一步是本人的选择 | 等人拍板 | agent（🔒 仅本人可判时） |
| 任意活跃值 | 本人叫停、无结论 | 叫停（归档） | 仅本人 |
| 叫停 | 本人明确复活 | 推敲中 | 仅本人 |
| 已结 | 永不重开（复发＝引用旧卡开新卡） | — | — |

状态行可带 `毕业：`（闭集 `未定 | 做现在 | 以后做 | 不做 | 已在别处`）、`去向：` 与 `审查：`；`毕业门判断` 旧字段仅兼容不回填。生命周期共享规则见 [`../README.md`](../README.md#卡的生命周期)。

## frontmatter

```yaml
---
status: 推敲中 # 活跃值：推敲中 / 待落地 / 等人拍板
opened: YYYY-MM-DD
---
```

离开目录时只改 `status`，保留其余字段。

## 🔒 只有用户能判定触发

状态行带 🔒 的卡，agent 只报告和建议，不自行判定触发、删卡或实施。
