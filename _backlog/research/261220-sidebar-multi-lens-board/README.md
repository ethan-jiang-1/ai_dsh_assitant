---
status: 已定性
opened: 2026-12-20
---

# 左栏三视角可折叠看板：Matters / Topics / Roles 多维度观察

> 状态：已定性 ｜ 立题：2026-12-20 ｜ 定性：2026-12-20
> 问题：如何将左栏从不可折叠的平铺列表重构为 Matters、Topics、Roles 三个可独立展开/合上的观察视角，使管理者能在同一导航面按事、按话题、按人自由切换与对照观察？
> 消费者：[产品契约（docs/contracts/product.md）](../../../docs/contracts/product.md) · [桌面 UX 与原生槽位布局（Agent Note）](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)
> 历史消费者：[左栏三视角收口 issue（已结）](../../_archive/settled_issues/261220-sidebar-multi-lens-and-role-collab.md) · [可逆归档与双通道召回 issue（已结）](../../_archive/settled_issues/261221-reversible-archive-and-dual-recall.md)
> 产出的卡：[261220-sidebar-multi-lens-and-role-collab.md](../../_archive/settled_issues/261220-sidebar-multi-lens-and-role-collab.md) · [261221-reversible-archive-and-dual-recall.md](../../_archive/settled_issues/261221-reversible-archive-and-dual-recall.md)
> 结论：经对照 `vendor/dsh` 0.3.0 与独立对抗审查，定案采用「`sidebar.workspaces` `100cqh` + `useSectionScroller` 吸顶 + Matters/Topics/Roles 三块独立折叠 + 扁平两行 Role 行（悬停双向高亮 + 门户化 `NMenu` 事项跳转）+ 原生 `application/x-dsh-session` 拖拽分栏 + `mode: 'continuable'` 右栏透视配合 `conversation.composer` (`priority: 5`) 只读预览条」，并由姊妹卡 `261221` 补齐「可逆快速归档与双通道无损召回」（将 `Archived` 从 `Matters` 内升格至左栏底部统一顶层保险箱，混排已归档 Matters 与 Topics、行内/批量归档+撤销、堵住 `retiredSessionIds` 泄漏、原生 `workspace/session-archived` 异步巩固非空白分话题、`session_recall` 富化 Cabinet 语义）；不采用 `mode: 'one-shot'` 伪造地址、`position: sticky` 吸顶、左栏内嵌 Matter 子树与物理删除历史会话。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261220-sidebar-multi-lens-board.md](261220-sidebar-multi-lens-board.md) | 调研说明：现状问题、三视角设计原理、三套原型方案说明、架构契合边界与两张收口卡的定案结论 | 2026-12-20 |
| [sidebar-multi-lens-prototype.html](sidebar-multi-lens-prototype.html) | 零依赖可交互 HTML 原型：支持三视角独立折叠、预设组合、跨视角高亮、联合搜索、中英/深浅色与现状对比 | 2026-12-20 |
