---
status: 已定性
opened: 2026-12-06
---

# 幕僚能力增长与「对话即养成」可行性研究：DSH 原生机制承重下的 A vs A+B 双轨评估

> 状态：已定性 ｜ 立题：2026-12-06
> 问题：面向普通高管，幕僚在记忆、知识、技能（打法）与规矩四条线上的能力增长，能否以「A. 对话即养成（日常说话、拖文件、批改交付 → 自动提议沉淀，面板仅兜底）」为主干、100% 复用 DSH 原生机制落地？哪些环节存在硬瓶颈必须由「B. 极薄能力工作台」双轨兜底？
> 历史消费者：[261206-v6-conversational-capability-growth.md](../../settled_issues/261206-v6-conversational-capability-growth.md)
> 产出的卡：[261206-v6-conversational-capability-growth.md](../../settled_issues/261206-v6-conversational-capability-growth.md) · [`BUG-441`](../../fixed_bugs/BUG-441-hard-guard-misses-skills-and-empty-knowledge-dirs.md) · [`BUG-442`](../../fixed_bugs/BUG-442-skill-provider-no-hot-reload-invalid-name-and-tier-bypass.md) · [`BUG-443`](../../fixed_bugs/BUG-443-kb-index-fts5-tf-loss-and-64kb-preview-clamp.md) · [`BUG-444`](../../fixed_bugs/BUG-444-subagent-seats-miss-b8-memory-deltas.md)
> 结论：已定案采用 **「A 为主干 85% + 极薄 B 兜底 15%」DSH-Native 双轨架构**（经二阶源码交叉核验修正 5 项 P0 契约偏差、4 项 P1 安全/门禁盲区与 3 项 P2 预算控盘），已随总收口卡全量落地结案并升格为 [2026-12-06-conversational-capability-growth.md](../../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md)。
> 归档：2026-12-06

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261206-dsh-native-capability-growth-feasibility.md](261206-dsh-native-capability-growth-feasibility.md) | 外部一线范式、`vendor/dsh` 原生原语与本仓安全/检索/门禁实查报告，含 A vs A+B 可行性结论与 DSH-Native 架构蓝图 | 2026-12-06 |
| [prototype-capability-growth-ux.html](prototype-capability-growth-ux.html) | 可交互高保真体验原型（明/暗双态 + 🔬 DSH 机制透视开关，完整演示轨道 A 五大对话养成场景与轨道 B 极薄兜底台） | 2026-12-06 |
