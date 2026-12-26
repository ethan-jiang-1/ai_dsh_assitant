---
status: 已定性
opened: 2026-12-26
---

# 借鉴 `05-shape-data-and-evals`：两头 Schema、确定性杠杆与不可作弊验收的仓内映射

> 结论：`05-shape-data-and-evals` 四路调研全部定性并落地：Batch A（BUG-1092–1094 + 4 处同族邻格）、`BUG-1097` 与 Wave 1–4 四张归口卡全量归档，全仓活跃 bug 清零；仅 M2-B（`cabinet_ask` 参数扩展 / 4 层分流散文去重 / 4 个 `defineTool` `enum` 的一次性 Rung 5 金样演进）因需真模型 `--mode live` 护航而停泊未做。收口地板：`pnpm check` 215 文件 1646 用例 + 17/17 门禁、`pnpm eval -- --mode replay --metamorphic` 37/37 + 6/6、`pnpm probe:gates` 33/33、`pnpm e2e` J1–J12 12/12 全绿；`vendor/dsh` 零改动。
> 状态：已定性 ｜ 立题：2026-12-26 ｜ 归档：2026-12-26
> 问题：对照外部方法包 `pstack/_for_coding_agents/05-shape-data-and-evals`（左头 Data/Schema、中间确定性脚本与去 `How` 派活、右头双编辑行为测与零泄题 Eval），全仓逐层审计本仓已有资产、已否决禁区与真实结构债，回答“哪些值得借、最小形态是什么、哪些不做、按什么顺序 promote”。
> 历史消费者：[261226-shape-data-and-evals-adoption.md（已结归档）](../../settled_issues/261226-shape-data-and-evals-adoption.md)
> 产出的卡：[261226-eval-hygiene-explain-number-and-probes.md（已结归档）](../../settled_issues/261226-eval-hygiene-explain-number-and-probes.md) · [261226-m1-schema-unions-and-write-locks.md（已结归档）](../../settled_issues/261226-m1-schema-unions-and-write-locks.md) · [261226-m2a-deterministic-runtime-levers.md（已结归档）](../../settled_issues/261226-m2a-deterministic-runtime-levers.md) · [261226-m4-agent-scripts-review-and-subtraction.md（已结归档）](../../settled_issues/261226-m4-agent-scripts-review-and-subtraction.md) · [BUG-1092（已修归档）](../../fixed_bugs/BUG-1092-brain-hooks-read-safe-utf8-silently-empties-write-path.md) · [BUG-1093（已修归档）](../../fixed_bugs/BUG-1093-verification-receipts-and-ifc-audit-skip-entry-validation.md) · [BUG-1094（已修归档）](../../fixed_bugs/BUG-1094-ledger-savers-quarantine-instead-of-aborting-on-escaped-or-unreadable.md) · [BUG-1095（已修归档）](../../fixed_bugs/BUG-1095-eval-exam-word-leak-and-coached-negative-control-prompts.md) · [BUG-1096（已修归档）](../../fixed_bugs/BUG-1096-asset-discipline-regex-misses-mid-name-round-slice-and-describe-bug-titles.md) · [BUG-1097（已修归档）](../../fixed_bugs/BUG-1097-dispatch-note-tool-result-dead-code-and-misclassified-verify-failure.md)

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261226-01-left-end-schema-and-state.md](261226-01-left-end-schema-and-state.md) | 左头数据建模、边界校验、fail-open 写路径与共享账本并发持久化盘点及互斥方案 | 2026-12-26 |
| [261226-02-agent-delegation-and-levers.md](261226-02-agent-delegation-and-levers.md) | 运行时 `cabinet_ask`/`cabinet_open_matter` 派活回执 Schema、断链确定性杠杆与 4 层散文去重 | 2026-12-26 |
| [261226-03-eval-hygiene-and-test-ruler.md](261226-03-eval-hygiene-and-test-ruler.md) | `checks/eval/` 去考场痕与 `explain-the-number`、测试双编辑第二刀、`asset-discipline` 与门禁探针缺口 | 2026-12-26 |
| [261226-04-coding-agent-middle-and-review.md](261226-04-coding-agent-middle-and-review.md) | 研发态脚本杠杆、反官僚减法派活、审查 `Dropped`/跨厂商升级与不借项（ADR 对照） | 2026-12-26 |
