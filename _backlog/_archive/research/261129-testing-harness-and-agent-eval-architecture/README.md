---
status: 已定性
opened: 2026-11-29
---

# 测试资产整理、Harness 控制面与生产级 Agent 评测架构（RE-01..04 × `vendor/dsh` 原生能力）

> 状态：已定性 ｜ 立题：2026-11-29
> 问题：结合 `ai_dev_harness_testing` 四条研究线（`RE-01` 测试策略、`RE-02` Harness 控制面、`RE-03` 用户视角 E2E 与探索、`RE-04` 生产 Agent 应用本体评测）以及钉住的 `vendor/dsh`（`0.2.1-rc.5`）原生测试/回放/快照/SDK/观测基础设施，本仓如何系统化整理现有测试资产、补齐 Agent 行为评测空白、最大化复用 DSH 官方打磨多年的底座（绝不重复造轮子、不碰 `vendor/dsh/`），并将核心规律内化为常驻工程宪法？
> 历史消费者：[261129-testing-harness-and-agent-eval-engineering.md](../../settled_issues/261129-testing-harness-and-agent-eval-engineering.md) · [docs/testing.md](../../../../docs/testing.md) · [2026-11-29-testing-harness-and-agent-eval-engineering.md](../../../../notes/implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md)
> 产出的卡：[261129-testing-harness-and-agent-eval-engineering.md](../../settled_issues/261129-testing-harness-and-agent-eval-engineering.md)
> 结论：确立「**五条质量宪法 + 四平面正交分工 + DSH-First 底座复用**」方案——① 将方法学内化至常驻宪法 [`docs/testing.md`](../../../../docs/testing.md)、[`AGENTS.md`](../../../../AGENTS.md) 与 [`.agents/skills/pre-push-evidence/SKILL.md`](../../../../.agents/skills/pre-push-evidence/SKILL.md)；② 零修改 `vendor/dsh/`、零引入外部重型 Eval 框架，在测试/根 `devDependencies` 直接复用 DSH 官方 7 套 `test-support` 包（`dsh-agent-loop-testkit`、`dsh-llm-replay`、`dsh-llm-mock-server`、`dsh-session-snapshot`、`dsh-loader-smoke`、`dsh-client-test-runtime`、`dsh-remote-mock`）、`@deepseek-ai/dsh-sdk-client`、上游 `session-stats`/`token-meter`/`session-query`/`session-telemetry` 与 `apps/web/tests/scaffold.ts` 锁时钟回放模式；③ `TE-S1..TE-S5` 全量交付（评测目录最终按仓库职责规范落地于 `checks/eval/`），并升格沉淀为决定笔记。
> 归档：2026-11-29

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261129-re01-re04-gap-audit-and-eval-methodology.md](261129-re01-re04-gap-audit-and-eval-methodology.md) | 盘点本仓 17 个测试文件、探针与模型可见行为面，逐项对照 `RE-01..RE-04` 拆出 5 大盲区、四平面架构与减法红线 | 2026-11-29 |
| [261129-vendor-dsh-native-testing-and-eval-primitives.md](261129-vendor-dsh-native-testing-and-eval-primitives.md) | 深度盘点 `vendor/dsh`（`0.2.1-rc.5`）全套测试/回放/故障模拟/快照/SDK/客户端运行时/观测与 Web E2E 原语及零入侵接入方案 | 2026-11-29 |
