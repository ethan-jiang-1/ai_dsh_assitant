---
status: 已定性
opened: 2026-11-29
---

# 多事项上下文隔离与专事会话机制：客厅接单 → 一事一会话（DSH 原生 + 生态实查）

> 状态：已定性 ｜ 立题：2026-11-29
> 问题：用户在主理人对话里一次嘱咐多件无关事项（例如同时交办“家庭 Party + 收购公司 + 技术培训”）时，为什么当前“单席单长会话 + 异步结果全回流客厅”会造成用户视角与模型上下文双重串台、专席串行堵车及 Lite-IFC 污点传染？结合 DSH 生态实装（`awesome-dsh-plugin/_digested/view_personal_agent`、`view_proactive_agent`、`view_session`、`view_ui`）与 `vendor/dsh` 原生子系统源码，技术和界面表现应该如何彻底重写这套上下文拓扑？
> 历史消费者：[261129-v5-matter-threads-and-native-subagents.md](../../settled_issues/261129-v5-matter-threads-and-native-subagents.md) · [2026-11-29-v5-matter-threads-and-native-subagents.md](../../../../notes/implemented/feature/2026-11-29-v5-matter-threads-and-native-subagents.md)
> 产出的卡：[261129-v5-matter-threads-and-native-subagents.md](../../settled_issues/261129-v5-matter-threads-and-native-subagents.md)
> 结论：已拍板采用**两层原生拓扑 + 配套 UI/UX** 升格为 V5 收口卡并全量落地——第 1 层（左栏原生根会话）保留唯一置顶客厅 `私人主理人` + N 个按事新建的独立专事会话（`cabinet-general`，Clean Handoff 零脏上下文、独立 Lite-IFC 污点域、事毕一键归档）；第 2 层（后台物理隔离专席）升级为调用 DSH 原生 `ctx.subagents.startActivation({ provider: 'spawn', childId, request: { agentPreset: targetSeat.preset, maxDepth: 1 }, delivery: 'caller' })`（跨事项真并行零排队、同事项 `(matterId, seatId)` 经 `sendMessage` 续聊、左栏原生隐藏零 DOM hack、页头经原生 `ui-subagent` 右栏分栏透视、归档自动联停）；客厅对话流通过原生 `tool.call.toolview` 渲染实时事项跳转卡，彻底杜绝长文刷屏客厅。
> 归档：2026-11-29

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261129-multi-matter-thread-architecture.md](261129-multi-matter-thread-architecture.md) | 实机三事项串台取证、DSH 生态头部方案对照、`vendor/dsh` 原生 `subagent(spawn+agentPreset)` / `ui-subagent` / `tool.call.toolview` / `ui-workspace` / `session-reference` 深度实查，以及三条路线与界面表现细节推敲 | 2026-11-29 |
