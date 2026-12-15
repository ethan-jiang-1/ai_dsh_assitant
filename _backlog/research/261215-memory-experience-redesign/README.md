---
status: 调研中
opened: 2026-12-15
---

# 261215-memory-experience-redesign：把记忆体验与 DREAM 想清楚——从文件账本到「它记得的」与可恢复作业

> 状态：调研中 ｜ 立题：2026-12-15
> 问题：为什么记忆区历史上的 UX/UI 一直让人「不忍看、不敢改」？如果目标是「用户尽量别操心，万一要操心时有清晰、低负担、够用的路径」，个人助理的记忆入口、页面呈现、对话内记忆操作、异常决策与 DREAM 整理应当怎样组织？以及 DREAM/记忆写入在会被打断、Agent 与人都会犯错的现实里，需要什么样的内部状态、数据底座和容错协议？
> 消费者：用户（立题人）｜独立 reviewer（待安排）｜[261215-memory-experience-redesign.md](../../issues/261215-memory-experience-redesign.md)（记忆体验总设计）｜[261215-dream-consolidation-mechanism.md](../../issues/261215-dream-consolidation-mechanism.md)（DREAM 机制）
> 产出的卡：[261215-memory-experience-redesign.md](../../issues/261215-memory-experience-redesign.md)
> 结论：

## 材料
| 文件 | 作用 | 日期 |
|---|---|---|
| [261215-review-brief.md](./261215-review-brief.md) | **评审交接**：用户原话、阅读顺序、已定/推荐/未决、证据地图、reviewer 检查清单与限制 | 2026-12-15 |
| [261215-memory-experience-research.md](./261215-memory-experience-research.md) | 研究底稿：历史审计、证据、方案比较、推荐设计、开放决策与给 reviewer 的检查清单 | 2026-12-15 |
| [261215-memory-experience-presentation.html](./261215-memory-experience-presentation.html) | 单文件 HTML 评审稿：历史、DREAM 机制、记忆体验与可点击原型 | 2026-12-15 |
| [261215-dream-state-and-fault-tolerance.md](./261215-dream-state-and-fault-tolerance.md) | 状态与容错研究底稿：四层状态、数据文件、检查点、幂等发布、apply/undo 事务、租约与验证矩阵 | 2026-12-15 |
| [261215-dream-state-and-fault-tolerance.html](./261215-dream-state-and-fault-tolerance.html) | 可交互 HTML 深潜：任选崩溃点、恢复行为、写协议与错误模型 | 2026-12-15 |

## 评审入口

独立 reviewer 先读 [评审交接](./261215-review-brief.md)。推荐顺序：

1. [261215-review-brief.md](./261215-review-brief.md)（范围、已定/未定、检查清单）
2. [主 HTML 评审稿](./261215-memory-experience-presentation.html)（历史、DREAM 机制、记忆体验、原型）
3. [状态与容错 HTML 深潜](./261215-dream-state-and-fault-tolerance.html)（崩溃模拟、数据底座、写协议）
4. 两张 `推敲中` 的 issue 卡（[记忆体验](../../issues/261215-memory-experience-redesign.md) · [DREAM 机制](../../issues/261215-dream-consolidation-mechanism.md)）
5. 两份研究底稿（[记忆体验](./261215-memory-experience-research.md) · [状态与容错](./261215-dream-state-and-fault-tolerance.md)）

## 相关材料

- DREAM 一手来源调研（另一研究题）：[261215-dream-mechanism-research.md](../261215-dream-memory-and-skill-consolidation/261215-dream-mechanism-research.md)
- DREAM 机制卡：[261215-dream-consolidation-mechanism.md](../../issues/261215-dream-consolidation-mechanism.md)
- 记忆体验总设计卡：[261215-memory-experience-redesign.md](../../issues/261215-memory-experience-redesign.md)

## 状态说明

本轮由用户 2026-12-15 的截图与要求引出：先把所有研究落在本目录，用 HTML 做便于人/评审 Agent 理解的呈现，再决定是否进入实现。研究底稿与 HTML 是评审入口；决策与验收住两张 issue 卡。后续用户追加「内部状态、底层数据支持与容错」要求，已增补状态与容错深潜（含可交互崩溃模拟），供独立评审。用户随后要求整理好上下文交另一个 reviewer；本页顶部的评审交接即该次评审的入口。在评审反馈前保持 `调研中`，不改运行代码。
