---
status: 已定性
opened: 2026-12-28
---

# 左栏「幕僚角色」三席点击后右侧反馈差异调查：双轨会话、空白态隐藏 Chrome 与成果归属分叉

> 状态：已定性 ｜ 立题：2026-12-28
> 问题：点击左栏「幕僚角色」中的 3 个席位（机要秘书 / 调研与情报官 / 财务与数据官）后，右侧主对话区、顶栏/伴随视图与右栏「成果速览」呈现明显不同的反馈形态；这些差异的根因是什么，哪些是有意设计、哪些是体验断层或数据缺陷？
> 历史消费者：[261228 角色界面一致性与交付物归属收口卡](../../settled_issues/261228-role-surface-parity-and-deliverable-provenance.md) · [产品契约 product.md](../../../../docs/contracts/product.md) · [面向普通用户的桌面 UX 与薄壳行动看板](../../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md) · [多事项隔离专事与原生子代理](../../../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md)
> 产出的卡：[261228-role-surface-parity-and-deliverable-provenance.md](../../settled_issues/261228-role-surface-parity-and-deliverable-provenance.md)
> 结论：已通过四轮全链路源码与实机取证查清根因（上游 U1–U5 空白态约束、`inbox-finance-check` 默认劫持「交给主理人拆解」、`authorSeatId` 寄生 SHA-256 核验回执、`tool/call` 早于写盘、`dispatch-coordinator.ts` 正文正则误贴、`recentDispatches.slice(-10)` 截断、阅读器未接 `verifierLabels`、三处 `cabinet-general` 专席越权文案及「我的幕僚」状态口径漂移），并完成零意外施工蓝图；已 promote 为实施收口卡并全量落地结案。
> 归档：2026-12-28

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261228-role-click-feedback-divergence.md](261228-role-click-feedback-divergence.md) | 2026-12-28 实机运行态三席取证对照、五层代码根因拆解、有意区分 vs 体验断层定性表与候选改进方向 | 2026-12-28 |
| [261228-deep-audit-and-fix-blueprint.md](261228-deep-audit-and-fix-blueprint.md) | 深度挖透：6 个隐藏硬坑、5 条上游只读边界、19 份交付包 × 33 条派单全量对账、IFC 安全核验、E1–E10 状态矩阵、Q1–Q3 拍板项与 4 切片零意外施工蓝图 | 2026-12-28 |
