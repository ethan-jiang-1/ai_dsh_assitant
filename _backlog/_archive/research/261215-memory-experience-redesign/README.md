---
status: 已定性
opened: 2026-12-15
---

# 261215-memory-experience-redesign：把记忆体验与 DREAM 想清楚——从文件账本到「它记得的」与可恢复作业

> 状态：已定性 ｜ 立题：2026-12-15
> 问题：为什么记忆区历史上的 UX/UI 一直让人「不忍看、不敢改」？如果目标是「用户尽量别操心，万一要操心时有清晰、低负担、够用的路径」，个人助理的记忆入口、页面呈现、对话内记忆操作、异常决策与 DREAM 整理应当怎样组织？以及 DREAM/记忆写入在会被打断、Agent 与人都会犯错的现实里，需要什么样的内部状态、数据底座和容错协议？
> 历史消费者：[261215-memory-experience-redesign.md](../../settled_issues/261215-memory-experience-redesign.md)（记忆体验总设计，已结）｜[261215-dream-consolidation-mechanism.md](../../settled_issues/261215-dream-consolidation-mechanism.md)（DREAM 机制，已结）
> 产出的卡：[261215-memory-experience-redesign.md](../../settled_issues/261215-memory-experience-redesign.md) · [261215-dream-consolidation-mechanism.md](../../settled_issues/261215-dream-consolidation-mechanism.md)
> 结论：已收敛为单一终版架构并在交互原型与两张已结收口卡中一对一对齐：① 全插件减法——全局注销 `conversation.view` 上的 `CABINET_MEMORY_VIEW_ID`（全部会话顶栏收敛为 `对话 | 进展与成果`，1v1 专席「安全与权限边界」迁入专席 `进展与成果`）、下线 `幕僚` 面板第 3 套记忆编辑、交付文档（+`toggle-golden`）归右栏/进展、承诺待办（+逾期复审）归进展/规矩，左栏「记忆」成为唯一全局入口并采用 `它记得的 | 学会的打法与资料` 双透镜 + 页脚 `后台整理记录 · 原始文件`；② 真实脏数据渲染与两步修——解析过滤老种子占位、列表剥离内联 `｜原话：`、仅同主题 `>=2` 条折叠、悬停 `[改]/[忘掉]` + 原地展开诚实范围/溯源（含外联席披露与手改后溯源更新）+ 持久多步「最近变化」撤销栈；③ 打通日常微整理与注入预算——DREAM 纳入非内密 `primary` 席 `advisors/<primary>/MEMORY.md`（专席与内密席严格隔离），容量预警对齐 `snapshot.ts` 2,500/3,000 字有效预算的 75%（1,875/2,250 字）并在 UI 实报，挂载 Web `cabinet-roster` `reconcileSeats()` 后与 `agentDefaultModel` 三级回退 + 低推理深度调用；④ 容错与安全闭环——模型输出 100% 只提案、自动无损清理仅限逐字重复与出厂占位且经 `MemoryWriteFacade` 留 `applies/` 可撤销，毫秒崩溃恢复靠整文件哈希、30 天用户撤销靠 `linePatch` 行级逆补丁，双桶配额 + 新轮取代旧 `optional` 防队列死锁，`guard.ts` 将 `shared/dream/` 整树跨后缀跨工具硬拒读写，并补齐 `needs_attention` 双终态与索引一键重建。
> 归档：2026-12-15

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261215-memory-and-dream-experience.html](./261215-memory-and-dream-experience.html) | **唯一终版 HTML**：终版总览、全插件减法拓扑、5 运行态联动原型（含双透镜/专席/整理恢复）、DREAM 宿主接线与 14 场景崩溃/长周期模拟器 | 2026-12-15 |
| [261215-memory-experience-research.md](./261215-memory-experience-research.md) | 记忆体验研究底稿：历史审计、全插件入口减法、真实脏数据规范与已收敛 UX 决策 | 2026-12-15 |
| [261215-dream-state-and-fault-tolerance.md](./261215-dream-state-and-fault-tolerance.md) | 状态与容错研究底稿：四层状态、`shared/dream/` 契约、整树围栏、两条写协议、行级撤销、双桶保留与验证矩阵 | 2026-12-15 |

## 入口导航

1. **视觉与交互总览**：先看 [终版交互体验与容错 HTML](./261215-memory-and-dream-experience.html)（一页打通产品界面、全插件减法与 14 场景容错演练）。
2. **行动卡（均已结案归档）**：[记忆体验收口卡](../../settled_issues/261215-memory-experience-redesign.md)（`已结` · `M1–M4`）· [DREAM 机制收口卡](../../settled_issues/261215-dream-consolidation-mechanism.md)（`已结` · `D1–D4`）。
3. **文字底稿细节**：[记忆体验研究底稿](./261215-memory-experience-research.md) · [状态与容错技术底稿](./261215-dream-state-and-fault-tolerance.md) · [DREAM 一手来源调研](../261215-dream-memory-and-skill-consolidation/261215-dream-mechanism-research.md)。

## 状态说明

本轮研究已完成多轮架构与真实源码校验并收敛为单一终版（已删除过程性评审分叉与多版 HTML 副本），所有决定已全量同步至两张已结 issue 卡；两张消费者卡均已结案归档，整目录随之迁入 `_backlog/_archive/research/`。
