---
status: 已定性
opened: 2026-12-28
---

# 第二轮剥洋葱：`06-what-and-eval-not-how` 深层病灶取证与 `/goal` 结构治本蓝图

> 状态：已定性 ｜ 立题：2026-12-28
> 问题：在第一轮采纳（`bdae696`）已落地术语/审查真源、文档初瘦身、2 个记忆 LLM Seam 与 1→3 仪式减法之后，剥洋葱深挖第 2–4 层：用本仓 `HEAD` 一手源码、TS Compiler API、450 张历史卡（含后棘轮 `BUG-1085`–`1120` 与近两次大提交实时造错）及测试/Eval 实测，查清「硬功夫 / 流程 / 下笔思路 / 智能体质量」尚未触动的根本病灶，并给出高置信度、可由 `/goal` 推动的分波结构改造方案。
> 历史消费者：[261228-what-and-eval-round2-structural-overhaul.md](../../settled_issues/261228-what-and-eval-round2-structural-overhaul.md) · [错误类别注册表](../../../ledgers/mistake-classes.md) · [错误类别机制 kill criterion](../../../triggers.md)
> 产出的卡：[261228-what-and-eval-round2-structural-overhaul.md](../../settled_issues/261228-what-and-eval-round2-structural-overhaul.md)
> 结论：四路一手取证证实第一轮仅触及表层，5 个深层结构真相仍在持续造错——① 静态门禁/冻结 CDP 对产品缺陷发现率为 `0%`（`0/42`、`0/9`），`BUG-1085`–`1120` 中 `50%` 是修补邻格/棘轮诱发回归，`7dbd19a`+`bdae696` 共 17 处缺陷靠 fresh-context 对抗审查截获，且防御层已现自噬（14+ 新 M1 卡与 `BUG-1099` 启机崩溃）；② `src/core/index.ts` 暴露 `752` 符号中 `54.3%` 零生产调用，`commitMatter` `10/17` 写点无锁，`GET /api/cabinet.state` 暗藏 3 处写盘变异，7 类解析器与 9 处双投影仍分叉漂移；③ `49/67` 宿主测试依赖伪造 `sessionController`/`sessionQuery` 的共享 harness，掩盖了真实 `state-route.ts` 顶层 `agentPreset` 缺陷，单文件 TDD 预检即耗 `1.96s–3.90s`，治理/元测试体量达产品代码 `65.9%`；④ `checks/eval/` 仅 `1/41` 多轮用例，2 组套件为戏台型假安心，`HEAD` `--audit-only` 已红且 `minPassPowerK: 1` 拒收第一轮 clean live 结果，`remember_preference`/`revise_memory`/`read_document` 零正例；⑤ `_backlog/methods/`（`77.9 KB`）仍指向陈旧外部 fork、`docs/contracts/` 堆积 `40+` 内部符号并现 `SQLite v3` vs `Schema v5` 活漂移、12 个仓内 skill 全常驻模型上下文。基于此设计 Wave A→E 分波垂直切片 `/goal` 蓝图与 `Q1`–`Q6` 前沿拍板清单，已 promote 至活跃总纲卡等待人类确认启动。

> 归档：2026-12-28

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261228-01-post-ratchet-bug-factory-forensics.md](261228-01-post-ratchet-bug-factory-forensics.md) | 剖析后棘轮 `BUG-1085`–`1120`、近两次巨型提交实时造错、修复密度耦合簇与「零产品发现率」悖论 | 2026-12-28 |
| [261228-02-deep-modules-and-structural-seams.md](261228-02-deep-modules-and-structural-seams.md) | 以深模块标尺复审第一轮拆文件、TS Compiler API 桶审计、11 个千行文件定性及 M6/M7/M8/M9 结构病灶全清单 | 2026-12-28 |
| [261228-03-testing-stubs-red-loop-and-gate-roi.md](261228-03-testing-stubs-red-loop-and-gate-roi.md) | 审计 `49/67` 假桩共享 harness 掩盖的真实生产缺陷、耦合与同义反复测试、`<2s` 红绿环瓶颈与治理 ROI | 2026-12-28 |
| [261228-04-ai-quality-prompts-and-workflow-friction.md](261228-04-ai-quality-prompts-and-workflow-friction.md) | 全量模型可见面 × Eval 矩阵、运行态提示词冲突与 Track C 候选、文档/`methods/` 摩擦及 11 项遗漏 Matt 机制 | 2026-12-28 |
| [261228-05-goal-blueprint-and-design-tree-frontier.md](261228-05-goal-blueprint-and-design-tree-frontier.md) | 综合五条深层真相，给出 Wave A–E `/goal` 蓝图、`Q1`–`Q6` 待拍板清单、30 天标尺与 `/goal` 启动口令 | 2026-12-28 |
