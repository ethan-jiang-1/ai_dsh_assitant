---
status: 已定性
opened: 2026-12-24
---

# 测试资产的 flake 暴露与 CI 成本：先给抖动装仪表

> 状态：已定性 ｜ 立题：2026-12-24
> 问题：当前 `tests/`、门禁采样与浏览器探针这套测试资产，flake 风险和 CI/测试成本实际落在哪里，下一笔钱最该花在什么地方？
> 历史消费者：[261224-flake-observability-and-quarantine.md](../../settled_issues/261224-flake-observability-and-quarantine.md)（已结，本调研的消费卡）
> 产出的卡：[261224-flake-observability-and-quarantine（已结）](../../settled_issues/261224-flake-observability-and-quarantine.md)
> 结论：测试设计本身是强项（1494 条、五级台阶、负控成体系），短板在 flake 的**观测与预算**：没有失败现场报告、重复运行或耗时趋势；已知事故的处置是降并发（`maxWorkers: 2`）和把等待预算从 5–20 秒抬到 30–60 秒。先补高频失败面的条件等待与 flake 仪表，再谈拆车道/加机器。
> 审查：agent — 2026-12-24，`pnpm verify` 17/17 通过；一次全量 `pnpm test` 1494/1494 通过。局限：单次样本，未再走 CI 的 CDP/release 面。
> 归档：2026-12-24

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261224-test-asset-assessment.md](261224-test-asset-assessment.md) | 盘点、一次全量实测、GitHub Actions 耗时回溯、风险面和优先级建议 | 2026-12-24 |
