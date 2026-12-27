---
status: 已定性
opened: 2026-12-27
---

# UI E2E 探索：界面调整后的 Story Charter、缺陷围猎与无痛工具评估

> 状态：已定性 ｜ 立题：2026-12-27 ｜ 归档：2026-12-27
> 问题：RE-61 的 Story Charter 方法在当前界面调整后能抓到什么真 Bug？为支持启动 / 模拟 / 留痕 / 日志 / 截屏 / 还原场景，是否还需要新增 E2E 工具投资？
> 历史消费者：[261227-ui-e2e-story-exploration](../../settled_issues/261227-ui-e2e-story-exploration.md)
> 产出的卡：[261227-bug-batch-remediation](../../settled_issues/261227-bug-batch-remediation.md) — 20 张 P1 + 1 张 P2（全部 `source: e2e` / `audit`，已修复归档于 fixed_bugs）
> 结论：9 条 Story Charter 发现 20 张 P1 + 1 张 P2 真缺陷，全部修复归档；21 张卡均有确定性回归或浏览器层证据，J1–J12 12/12、walk:dirty green；工具结论是不新增框架/门，沿用 DSH 原生与隔离 e2e home 薄封装。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261227-charters-and-results.md](261227-charters-and-results.md) | 合同推导的 9 条 Story Charter、隔离现场、逐条结果与产出 BUG 卡；含 2 条证伪撤回 | 2026-12-27 |
| [261227-e2e-tooling-assessment.md](261227-e2e-tooling-assessment.md) | 启动/模拟/留痕/日志/截屏/还原：DSH 原生能力够不够、还缺什么、最小投资结论 | 2026-12-27 |
