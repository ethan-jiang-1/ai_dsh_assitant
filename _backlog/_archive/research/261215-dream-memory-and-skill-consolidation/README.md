---
status: 已定性
opened: 2026-12-15
---

# 261215-dream-memory-and-skill-consolidation：网上所说的「DREAM 机制」（定时整理 memory / skill）到底是什么

> 状态：已定性 ｜ 立题：2026-12-15
> 问题：网上常被称作「DREAM」的机制——定时/空闲时在后台整理 memory、skill 等持久状态——到底是什么？有哪些真实的一手实现（OpenAI ChatGPT「dreaming」、Anthropic「The components of agent memory / sleep-time compute」、火山方舟 Dream、Letta sleep-time compute、OpenClaw/Claude Code 生态 skill），它们各自整理什么、怎么触发、怎么防漂移/纠错/回滚；对「私人助理」这类长期运行的记忆与技能系统有没有可借的机制，我们又该以什么形状落地？
> 历史消费者：[261215-dream-consolidation-mechanism.md](../../settled_issues/261215-dream-consolidation-mechanism.md)（DREAM 机制设计收口卡，已结）｜[261215-memory-experience-redesign.md](../../settled_issues/261215-memory-experience-redesign.md)（记忆体验收口卡，已结）
> 产出的卡：[261215-dream-consolidation-mechanism.md](../../settled_issues/261215-dream-consolidation-mechanism.md) · [261215-memory-experience-redesign.md](../../settled_issues/261215-memory-experience-redesign.md)
> 结论：DREAM 是跨系统对「后台巩固」的共用隐喻而非单一机制，核心价值在 6 个可拆装部件（机会/事件触发、干净作用域输入、对照证据纠错与技能分轨、输入不可变 + 输出可弃、写权限分层与阈值门、可验证回滚），必须严格避开盲目固定 cron、硬死规则、共享文件并发直写与把技能混进记忆库；其全部可借鉴结论与证据分级（含未证实外部口径标注）已收敛落地进两张已结收口卡与终版体验设计包。
> 归档：2026-12-15

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261215-dream-mechanism-research.md](./261215-dream-mechanism-research.md) | 一手来源调研：OpenAI / Anthropic / 火山方舟 / Letta / OpenClaw 各家 dreaming 机制对照、触发模型、失败模式、六部件机制解剖与本仓可借鉴/不适用清单 | 2026-12-15 |

相关终版设计：[终版交互体验与容错 HTML](../261215-memory-experience-redesign/261215-memory-and-dream-experience.html) · [记忆体验研究底稿](../261215-memory-experience-redesign/261215-memory-experience-research.md) · [状态与容错技术底稿](../261215-memory-experience-redesign/261215-dream-state-and-fault-tolerance.md)；两张消费者行动卡见本页顶部。

## 状态说明

本轮由用户点名立题的一手外部来源调研已全部定性收敛，结论已被 [记忆体验与 DREAM 终版设计](../261215-memory-experience-redesign/README.md) 及两张行动卡充分吸收；两张行动卡均已结案归档，题名页随迁 `_backlog/_archive/research/`。
