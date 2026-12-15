---
status: 调研中
opened: 2026-12-15
---

# 261215-dream-memory-and-skill-consolidation：网上所说的「DREAM 机制」（定时整理 memory / skill）到底是什么

> 状态：调研中 ｜ 立题：2026-12-15
> 问题：网上常被称作「DREAM」的机制——定时/空闲时在后台整理 memory、skill 等持久状态——到底是什么？有哪些真实的一手实现（OpenAI ChatGPT「dreaming」、Anthropic「The components of agent memory / sleep-time compute」、火山方舟 Dream、Letta sleep-time compute、OpenClaw/Claude Code 生态 skill），它们各自整理什么、怎么触发、怎么防漂移/纠错/回滚；对「私人助理」这类长期运行的记忆与技能系统有没有可借的机制，我们又该以什么形状落地？
> 消费者：用户（立题人）｜[261215-dream-consolidation-mechanism.md](../../issues/261215-dream-consolidation-mechanism.md)（DREAM 机制设计推敲）｜[261215-memory-experience-redesign.md](../../issues/261215-memory-experience-redesign.md)（记忆体验总设计）
> 产出的卡：[261215-dream-consolidation-mechanism.md](../../issues/261215-dream-consolidation-mechanism.md) · [261215-memory-experience-redesign.md](../../issues/261215-memory-experience-redesign.md)
> 结论：

## 材料
| 文件 | 作用 | 日期 |
|---|---|---|
| [261215-dream-mechanism-research.md](./261215-dream-mechanism-research.md) | 一手来源调研：OpenAI / Anthropic / 火山方舟 / Letta / OpenClaw 各家 dreaming 机制对照、触发模型、失败模式、六部件机制解剖与本仓可借鉴/不适用清单 | 2026-12-15 |

相关整体评审：[评审交接](../261215-memory-experience-redesign/261215-review-brief.md) · [HTML 评审稿](../261215-memory-experience-redesign/261215-memory-experience-presentation.html) · [记忆体验研究底稿](../261215-memory-experience-redesign/261215-memory-experience-research.md) · [状态与容错深潜](../261215-memory-experience-redesign/261215-dream-state-and-fault-tolerance.html)；两张行动卡见本页顶部。

## 状态说明

本轮由用户点名立题，先做外部一手来源调研（OpenAI / Anthropic / 火山方舟 / Letta / OpenClaw 等），
材料已产出；设计推敲与拍板住 issue 卡。题保持 `调研中`，直到结论落定、消费者离开再按规则定性/归档。
