---
status: 已定性
opened: 2026-12-21
---

# 提交时质量：从四轮 177 张缺陷卡到常驻防线

> 状态：已定性 ｜ 立题：2026-12-21 ｜ 定性：2026-12-21
> 问题：四轮对抗审计抓出 177 张缺陷卡（Round-4 单轮 74 张），既有 1197 条测试与 17 道门禁几乎没抓到。如何把质量前移到「代码提交的时刻」，而不是每轮再抓 20+ 个 bug？
> 历史消费者：[261221-quality-at-commit-hardening](../../settled_issues/261221-quality-at-commit-hardening.md) · [Testing ADR Note](../../../../notes/implemented/testing/2026-12-21-quality-at-commit-constructive-invariants-and-adversarial-review.md)
> 产出的卡：[261221-quality-at-commit-hardening](../../settled_issues/261221-quality-at-commit-hardening.md)
> 结论：修正 Round-4 引用口径（27/74 为 R1–R3 近期邻格/回潮、27/74 仅引 `<671` 早期建功能卡、20/74 无 `<774` 引用，且 56/74 为 P2）；放弃自研 `probe:mutation`、手工 `contract-clauses.yaml`、门禁自动变异引擎与 `backlog:stats`，收敛落地四项高杠杆提交时防线：构造性防错（parse-and-compare / 编译期穷尽签名 / SSOT / fail-closed）、永久域内不变量套件直进 `pnpm test:spec`、分级提交前 fresh-context 4 枪对抗复核 skill（`commit-adversarial-review`）、以及小提交 + 二犯必重构 + 清理 429 负载 flake。
> 归档：2026-12-21

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261221-quality-at-commit.md](261221-quality-at-commit.md) | 主报告：修正后的四轮缺陷底账、构造性根因诊断、外部证据纠偏与采纳/否决定性 | 2026-12-21 |
