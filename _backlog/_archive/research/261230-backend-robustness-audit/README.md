---
status: 已定性
opened: 2026-12-30
---

# 底层逻辑健壮性审计：按用户故事四边界逐项敲打

> 状态：已定性 ｜ 立题：2026-12-30 ｜ 归档：2026-12-31
> 问题：在 UI/UX 趋稳后，支撑它的底层工作流、安全隔离、记忆/成长与核验/同步逻辑在真实与对抗用户故事下是否健壮？存在哪些经源码证实的漏洞与结构性隐患？如何归并成高信心的 L1 调整/重构方案？
> 历史消费者：[261230 后端健壮性审计与重构落地卡](../../settled_issues/261230-backend-robustness-user-story-audit.md)
> 产出的卡：[261230 后端健壮性审计与重构落地卡](../../settled_issues/261230-backend-robustness-user-story-audit.md)
> 结论：完成四边界对抗读码审计（10 项去重 P0 + 28+ 项 P1/P2 及稳固基线），归并为四条 L1 重构轨道与四波垂直定论（T1–T12）：Wave 1（安全底线：`tool-subagent-control` 物理移除与硬红线、`cabinet_ask` 正向污点传导、蓝图包白名单与 `deskDir` 校验、`cabinet_calc` 跨 realm 隔离与异步无阻塞化）；Wave 2（运行态生命周期，已拍板 F1=A 搬家后归档重开透明迁新会话、F2=A 接入 DSH 0.3.0 原生冷恢复 `sendMessage`、无环锁序与 HMR/CAS 收口）；Wave 3（数据/记忆/成长，已拍板 F3=A 提升冻结快照预算至 `18_000` 并预留核心记忆头、`ingest_knowledge` 污点与防自动落盘、活记忆/冲突/撤销与 DREAM 原子发布）；Wave 4（核验/读取/同步，已拍板 F4=A 单一信任源——仅宿主 `verify_deliverable` 回执可授 `host-recomputed`，`verification.json` 永远为 `seat-declared`，同时收口文档解析、例程孤儿日程/Inbox 持久与前端惰性防连击原语）。

## 材料
| 文件 | 作用 | 日期 |
|---|---|---|
| [261230-story-audit-overview.md](261230-story-audit-overview.md) | 跨四边界去重总览、L1 轨道归并、已加固基线与逐项敲打顺序表 | 2026-12-30 |
| [261230-b1-workflow-lifecycle-audit.md](261230-b1-workflow-lifecycle-audit.md) | 边界 1 审计：事项生命周期、并行子代理派单、席位轮转/搬家与 HMR | 2026-12-30 |
| [261230-b2-security-ifc-audit.md](261230-b2-security-ifc-audit.md) | 边界 2 审计：Lite-IFC 污点、ToolPolicy/MCP、路径围栏、SSRF 与蓝图/计算沙箱 | 2026-12-30 |
| [261230-b3-memory-dream-growth-audit.md](261230-b3-memory-dream-growth-audit.md) | 边界 3 审计：活记忆、背景巩固、DREAM 整理、冲突冻结与能力成长闭环 | 2026-12-30 |
| [261230-b4-verify-routines-client-sync-audit.md](261230-b4-verify-routines-client-sync-audit.md) | 边界 4 审计：核验可信度、文档解析、收件箱/例程与 Client↔Host 同步 | 2026-12-30 |
| [261230-wave1-security-core-design.md](261230-wave1-security-core-design.md) | Wave 1 定论（T1+T2）：跨档信道闭环、蓝图包白名单与 `cabinet_calc` 异步隔离 | 2026-12-30 |
| [261230-wave2-runtime-lifecycle-design.md](261230-wave2-runtime-lifecycle-design.md) | Wave 2 定论（T3+T4+T6，已拍板 F1=A/F2=A）：无环锁序、DSH 0.3.0 冷恢复续聊与生命周期收口 | 2026-12-30 |
| [261230-wave3-data-memory-growth-design.md](261230-wave3-data-memory-growth-design.md) | Wave 3 定论（T5+T7+T8+T9，已拍板 F3=A）：安全 P1 收口、知识入库污点、活记忆撤销与 DREAM/预算对齐 | 2026-12-30 |
| [261230-wave4-verify-routines-client-design.md](261230-wave4-verify-routines-client-design.md) | Wave 4 定论（T10+T11+T12，已拍板 F4=A）：核验绿标诚信、文档解析、例程收件箱与前端防连击原语 | 2026-12-30 |
