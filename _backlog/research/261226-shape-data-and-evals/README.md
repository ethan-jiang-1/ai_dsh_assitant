---
status: 调研中
opened: 2026-12-26
---

# 借鉴 `05-shape-data-and-evals`：两头 Schema、确定性杠杆与不可作弊验收的仓内映射

> 状态：调研中 ｜ 立题：2026-12-26
> 问题：对照外部方法包 `pstack/_for_coding_agents/05-shape-data-and-evals`（左头 Data/Schema、中间确定性脚本与去 `How` 派活、右头双编辑行为测与零泄题 Eval），全仓逐层审计本仓已有资产、已否决禁区与真实结构债，回答“哪些值得借、最小形态是什么、哪些不做、按什么顺序 promote”。
> 消费者：[261226-shape-data-and-evals-adoption.md](../../issues/261226-shape-data-and-evals-adoption.md) · [261226-eval-hygiene-explain-number-and-probes.md](../../issues/261226-eval-hygiene-explain-number-and-probes.md)
> 产出的卡：[261226-eval-hygiene-explain-number-and-probes.md](../../issues/261226-eval-hygiene-explain-number-and-probes.md) · [BUG-1092（已修归档）](../../_archive/fixed_bugs/BUG-1092-brain-hooks-read-safe-utf8-silently-empties-write-path.md) · [BUG-1093（已修归档）](../../_archive/fixed_bugs/BUG-1093-verification-receipts-and-ifc-audit-skip-entry-validation.md) · [BUG-1094（已修归档）](../../_archive/fixed_bugs/BUG-1094-ledger-savers-quarantine-instead-of-aborting-on-escaped-or-unreadable.md) · [BUG-1095（已修归档）](../../_archive/fixed_bugs/BUG-1095-eval-exam-word-leak-and-coached-negative-control-prompts.md) · [BUG-1096（已修归档）](../../_archive/fixed_bugs/BUG-1096-asset-discipline-regex-misses-mid-name-round-slice-and-describe-bug-titles.md) · [BUG-1097（已修归档）](../../_archive/fixed_bugs/BUG-1097-dispatch-note-tool-result-dead-code-and-misclassified-verify-failure.md)

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261226-01-left-end-schema-and-state.md](261226-01-left-end-schema-and-state.md) | 左头数据建模、边界校验、fail-open 写路径与共享账本并发持久化盘点及互斥方案 | 2026-12-26 |
| [261226-02-agent-delegation-and-levers.md](261226-02-agent-delegation-and-levers.md) | 运行时 `cabinet_ask`/`cabinet_open_matter` 派活回执 Schema、断链确定性杠杆与 4 层散文去重 | 2026-12-26 |
| [261226-03-eval-hygiene-and-test-ruler.md](261226-03-eval-hygiene-and-test-ruler.md) | `checks/eval/` 去考场痕与 `explain-the-number`、测试双编辑第二刀、`asset-discipline` 与门禁探针缺口 | 2026-12-26 |
| [261226-04-coding-agent-middle-and-review.md](261226-04-coding-agent-middle-and-review.md) | 研发态脚本杠杆、反官僚减法派活、审查 `Dropped`/跨厂商升级与不借项（ADR 对照） | 2026-12-26 |
