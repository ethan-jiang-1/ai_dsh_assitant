---
status: 已定性
opened: 2027-01-01
---

# DSH 0.4.0 升级后的界面、衔接与底层支持审计：先找系统性缺口，再决定治理路线

> 状态：已定性 ｜ 立题：2027-01-01 ｜ 归档：2027-01-01
> 问题：DSH 从 0.3.0 升到 0.4.0、且近期界面调整较多之后，真实 Web 用户路径的界面、交互衔接与底层支持还有哪些未被现有自动化捕获的问题？它们能否归并为少数根因，并据此选择体系化、最稳妥的治理方式？
> 历史消费者：[DSH 0.4.0 升级后的界面、衔接与底层支持体系化审计](../../settled_issues/270101-dsh-040-surface-audit.md)
> 产出的卡：[DSH 0.4.0 升级后的界面、衔接与底层支持体系化审计](../../settled_issues/270101-dsh-040-surface-audit.md)
> 结论：owner 已确认默认 Cabinet 保持“安静、隐私优先、行动看板中心”：`session-search-sqlite` 与 `session-log-deepseek` 默认关闭，D1 保持 `primary` 且默认隐藏/标注共享辅助模型区，0.4 原生 Workspace 新 UI 默认不采用；首轮治理按 issue 卡推进，Workspace ID/文件权限/remote-host/运行中删除等留作第二波。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [270101-dsh-040-surface-audit.md](270101-dsh-040-surface-audit.md) | 逐页 UI 审查、证据与问题地图（持续更新） | 2027-01-01 |
| [270101-dsh-040-upstream-delta.md](270101-dsh-040-upstream-delta.md) | DSH 0.3→0.4 上游升级面、对本仓的潜在影响与待实测假设 | 2027-01-01 |
