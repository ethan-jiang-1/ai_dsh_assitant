---
status: 已定性
opened: 2026-12-05
---

# 幕僚显性化与可定制架构：组织、能力定义与专属知识库调研

> 状态：已定性 ｜ 立题：2026-12-05
> 问题：如何将幕僚的组织拓扑、个体能力定义、专属技能与知识库从分散的隐式代码与种子中显性化抽象出来，使本仓在严守 DSH 原生契约、物理三档隔离与薄客户端预算的前提下，清晰、灵活且安全地支持幕僚编队的定制与演进？
> 历史消费者：[261205-explicit-cabinet-customization.md](../../settled_issues/261205-explicit-cabinet-customization.md)
> 产出的卡：[261205-explicit-cabinet-customization.md](../../settled_issues/261205-explicit-cabinet-customization.md)
> 结论：已验证 `vendor/dsh`（`dsh-v0.2.1-rc.5`）9 项原生能力边界与 `node:sqlite` lazy-open + `dshCachePath` 模式；定案采用随包自闭 `packs/executive-cabinet/`（`pack.yaml` + `advisors/<id>/seat.yaml`）、三档静态 Preset 天花板 + 原生 `agent.ctx.tools.restrict` / `system-prompt/assemble` / `skills.registerProvider`（将 `bundledSkillDir` 从 Preset 层迁出以绕过 `ScopedLayers` 只增不减约束）/ `'agent/request'`、三层 DSH-First `KnowledgeCollection`（3a 原生与精细 IFC + 3b 惰性 FTS5）及 `.pack-lock.json` + CLI + 薄 UI 路线，已全量落地并升格为 [2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md](../../../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md)。
> 归档：2026-12-05

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261205-cabinet-customization-architecture.md](261205-cabinet-customization-architecture.md) | DSH-First 架构调研：本仓 6 大盲区盘点、`vendor/dsh` 9 项原生能力与 `agent-team` 核查、四轴显性抽象方案与分期路线 | 2026-12-05 |
