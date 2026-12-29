---
status: 已定性
opened: 2026-12-29
---

# What & Eval Not How 第 4 轮剥洋葱：1,121 张缺陷卡背后的深层结构根因与根本改观方案

> 状态：已定性 ｜ 立题：2026-12-29
> 问题：在前三轮已落地 `CODING_STANDARDS.md`、`GLOSSARY.md`、`src/core/` 8 域入口、`KeyedSerialQueue` + `writeJsonCas`、`docs/contracts/agent-behavior.md`（`AB-1..AB-28`）与 Round 3 `50×3` live 过线的前提下，为何本仓累计仍达 1,121 张缺陷卡且 2026-12-23 棘轮后仍新增 108 张（`M8` / `M9` / `M1` / `M12` 占比反升）？从硬功夫、反馈环、下笔改代码思路与智能体质量观四个维度，究竟哪几处根本结构还未改对，应如何不重复前三轮地彻底改观？
> 历史消费者：[261229-what-and-eval-round4-root-remediation.md](../../settled_issues/261229-what-and-eval-round4-root-remediation.md)
> 产出的卡：[261229-what-and-eval-round4-root-remediation.md](../../settled_issues/261229-what-and-eval-round4-root-remediation.md)
> 结论：已以全仓代码、测试、评测与 Git 一手实证定位 4 组未被前三轮消灭的深层缺陷制造机——① 18/19 条 `/api/cabinet.*` HTTP 路由无端到端共享强类型契约 + 客户端 53 处 `useEffect` 缺统一并发防竞态原语（直驱 `M8=36/33.3%` 与客户端 `M7`/`M9`/`M11`）；② `src/host/` 23,456 行伪薄适配层（8 个文件 `>1,100` 行、散落 50 处可变 `Map`/`Set`/`KeyedSerialQueue`）缠死状态机与 DSH I/O + `src/core/` 公开导出仍达 526 个（119 个 test-only、30 个外部零消费）（直驱 `M7`/`M9`）；③ `pnpm tdd` 实测 `core` 6.17s / `host` 52.65s / `client` >40s 未完，毁掉 2 秒必红反馈环 + 50/68 `tests/host/*.spec.ts` 走 stub 假桩、`checks/eval/lib/harness-adapter.ts:831` 已漂移回被禁假顶层 `agentPreset` + `checks/`+`tools/`+`probes/` 达 46,380 行（占生产 `src/` 65.6%）且 `checks/` 占近期 `fix`/`BUG-` 热点 7/25（直驱 `M1=26/24.1%` 与 `M12=18/16.7%`）；④ AI 质量层 5 处结构错位（`pins.prompt_sha` 绑 48 个路径的 git SHA 制造逆向激励，致 `ba426b4` 故意延期修 `verify-deliverable-tool.ts:199` 现网谎言；48/50 单轮考题缺多席位端到端闭环与错恢；10 例滞留 `engine: sdk` 重复轨道；Lobby 仍暴露 `cabinet_ask` 且 `render()` 塞入 `dispatchId` 诱饵；5 分钟人工抽验缺机器工具且 Track C 未闭环）。已晋升为 Wave A–E 垂直切片收口卡并全量落地归档。
> 归档：2026-12-29

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261229-01-round1-to-3-dedup-and-post-ratchet-forensics.md](261229-01-round1-to-3-dedup-and-post-ratchet-forensics.md) | Round 1–3 去重台账、1,121 卡定量解剖、M1–M12 棘轮前后迁移表、修复热点与 ADR/否决边界核对 | 2026-12-29 |
| [261229-02-craft-and-architecture-root-causes.md](261229-02-craft-and-architecture-root-causes.md) | 硬功夫与架构三大病灶：18/19 无类型路由、23.5K 伪薄宿主与 core 导出泄露、客户端 53 处 `useEffect` 并发缺口 | 2026-12-29 |
| [261229-03-loops-harnesses-and-workflow-root-causes.md](261229-03-loops-harnesses-and-workflow-root-causes.md) | 反馈环与工作流三大病灶：52s 假快道、50/68 stub 与漂移假桩、46.4K 元系统自噬与事前 What/双轴审查缺口 | 2026-12-29 |
| [261229-04-ai-quality-eval-and-prompt-paradigm.md](261229-04-ai-quality-eval-and-prompt-paradigm.md) | AI 质量 5 处结构错位：`prompt_sha` 逆向激励、48/50 单轮偏置、代码兜底 vs 散文许愿、52.5KB 膨胀与 Track C、抽验工具缺失 | 2026-12-29 |
| [261229-05-round4-goal-blueprint-and-frontier.md](261229-05-round4-goal-blueprint-and-frontier.md) | Wave A–E 垂直切片蓝图、设计树 Frontier 拍板 4 题、预约定公开 Seam、验收指标与止损条件 | 2026-12-29 |
