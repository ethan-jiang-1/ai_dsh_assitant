---
status: 已定性
opened: 2026-12-28
---

# 采纳 `06-what-and-eval-not-how` 与 Matt Pocock 工程体系：从「千 BUG 事后补丁」转向「锁 What / Seam / 独立验收、放手 How」

> 状态：已定性 ｜ 立题：2026-12-28
> 问题：对照 `mattpocock-skills/_for_coding_agents/06-what-and-eval-not-how`（及全局已安装的 Matt Pocock 技能体系），基于本仓 1,120 张历史 BUG、12 类全破熔断与 47% 治理仪式税的实测现状，诊断「硬功夫 / 流程 / 下笔思路 / 智能体质量」四处病根，并给出可证伪、减法优先的根本改观采纳路线与待人类拍板清单。
> 历史消费者：[261228-what-and-eval-not-how-foundation.md](../../settled_issues/261228-what-and-eval-not-how-foundation.md) · [错误类别机制 kill criterion](../../../triggers.md) · [错误类别注册表](../../../ledgers/mistake-classes.md)
> 归档：2026-12-28
> 产出的卡：[261228-what-and-eval-not-how-foundation.md](../../settled_issues/261228-what-and-eval-not-how-foundation.md)
> 结论：经首轮全景体检与二次源码勘误，确认立即 promote 零破坏基石切片 S1–S3（`GLOSSARY.md` + `CODING_STANDARDS.md`、`AGENTS.md`/`docs/testing.md` 大减法并立清 AI 三层边界、抽出 `consolidateSessionMemory`/`planDreamConsolidation` 具名 LLM Seam 并补齐 `dream_consolidation` 真模型 Eval）；同时纠偏两处判断（保留实证拦截 11 个缺陷的高危 `Adversarial-Review:`、Wave 4 靶标顺位更新为 `state-and-seat.ts` + `service.ts`），并将涉及既有门禁与提交税的 4 项减法（S4）列为待人类勾选决策项。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261228-01-bug-forensics-and-four-root-causes.md](261228-01-bug-forensics-and-four-root-causes.md) | 用本仓实测指标还原 1,120 张缺陷与 12 类全破熔断的真实成因，并复盘前三次方法论消化为何仍未带来根本改观 | 2026-12-28 |
| [261228-02-matt-pocock-mapping-and-repo-fit.md](261228-02-matt-pocock-mapping-and-repo-fit.md) | 核对 Matt 思想包与本仓资产及 `notes/rejected/` 禁区的契合与冲突，划定全局 Matt Skills 与仓内技能协同分工及四根杠杆 | 2026-12-28 |
| [261228-03-adoption-roadmap-and-decisions.md](261228-03-adoption-roadmap-and-decisions.md) | 对比三套互斥采纳档位，给出档位 B 四波演进路线、Design-Tree Frontier 5 个待人类拍板问题与 30 天成效标尺 | 2026-12-28 |
| [261228-04-second-pass-forensics.md](261228-04-second-pass-forensics.md) | 二次深挖勘误：定位 1 改 3 提交放大器、保留高危 `Adversarial-Review:`、修正 Wave 4 试点顺位与核验开工前提 | 2026-12-28 |
