---
status: 已定性
opened: 2026-12-10
---

# 面向 Flash Agent 的显性定制面与认知/流程分层核验：把 261210 之后剩余的真 Gap 逐条对账到 DSH 原生源码

> 状态：已定性 ｜ 立题：2026-12-10 ｜ 归档：2026-12-11
> 问题：① 261210 单包合并 + 显性化落地后，面向新 Flash Agent 的定制面与角色/关系表达还有哪些真实 Gap？② 逐条核验 P0/P1/P2 建议与钉住上游 `vendor/dsh`（`dsh-v0.2.2-rc.5`）、现有门禁（Gate 1–16）、四份薄合同及已否决路线是否 100% 兼容？③ 如何把「智能体内容层（Cognitive）」与「传统确定性流程层（Procedural）」清晰切开、并排出零回归风险的切片顺序？
> 历史消费者：[261210 收口卡：Flash Agent 显性定制面与认知/流程分层落地](../../settled_issues/261210-flash-agent-customization-surface.md)
> 产出的卡：[261210 收口卡：Flash Agent 显性定制面与认知/流程分层落地](../../settled_issues/261210-flash-agent-customization-surface.md)
> 结论：① 261210 显著清除了双包迷惑并搭起显性化骨架，但对照“新 Flash Agent 一眼看懂角色/关系并低摩擦迭代”目标，实证仍有 5 处硬 Gap（空壳 Schema 且漏必填项、`disableNativeTools` 与 DSH 0.2.2 原生能力错配、4 组声明死字段、提示词散落 8 处且漏行业硬编码、`activePack` 面板断链与缺少 `preview-prompt` 透视）；② **重大 DSH 原生核验发现**：钉住的 `dsh-v0.2.2-rc.5` 中 `agent.ctx.tools.restrict()` **已原生支持裁剪 preset 祖先层工具**（`schedule_create`/`web_search`/`todo_write`/`present`/`ask_user_question`/`glob`/`grep`/`subagent` 等），且上游 `tool-schedule`/`tool-fs` 的 `systemPrompt.section` 会在工具被 restrict 后自动返回空串——**无需把 `tool-schedule` 提升到全局层（不破 Gate 4 物理隔离）**，只需修 `verify-tool.ts` 与 `state-and-seat.ts` 误读全局 `ctx.tools.schemas()` 的缺陷即可一次打通；③ 落地必须严格区分「零金样 diff 的契约/工具/修复切片（S1–S2）」与「模型可见行为切片（S3–S5）」，P2 多跳/team 编排不混入本批。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261210-dsh-native-and-customization-verification.md](261210-dsh-native-and-customization-verification.md) | 逐条核验全部推荐项 × 钉住 `vendor/dsh`（`dsh-v0.2.2-rc.5`）源码、本仓代码、Gate 1–16 与 ADR 边界 | 2026-12-10 |
| [261210-cognitive-vs-procedural-seam-design.md](261210-cognitive-vs-procedural-seam-design.md) | 智能体内容层（Cognitive）vs 传统确定性流程层（Procedural）散落盘点、分界面设计与 S1–S5 切片回归账 | 2026-12-10 |
