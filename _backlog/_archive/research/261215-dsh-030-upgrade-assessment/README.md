---
status: 已定性
opened: 2026-12-15
---

# DSH 0.2.2 → 0.3.0 升级评估：本仓适配面与顺带发现的迁移手册盲区

> 状态：已定性 ｜ 立题：2026-12-15
> 问题：① 对照上游 `_misc/plugin-migration-0.2.2-to-0.3.0/` 迁移手册，本仓从 `dsh-v0.2.2-rc.5` 升到 `dsh-v0.3.0-rc.2` 需要适配哪些面、有没有手册未覆盖的盲区；② 哪些是 P0 阻断（装完即被预检禁用 / 启动失败 / 真机行为错误），哪些是 P1 静默失效，哪些只是文档与测试装置。
> 历史消费者：[261215-upgrade-dsh-030.md](../../settled_issues/261215-upgrade-dsh-030.md)（升级实施卡，已结案归档）
> 产出的卡：[261215-upgrade-dsh-030.md](../../settled_issues/261215-upgrade-dsh-030.md)
> 结论：DSH `0.3.0-rc.2` 升级已落地：`engines.dsh` 断代、`dsh-session` 值导入拆分、客户端 `ctx.root` 改为 `ctx[Context.root]`、Headless overlay 去重复 insert 并补 `tool-fs.applyPatch: false`、3 条已删行死覆盖清理；产出卡已结，决策见 [2026-12-15 Note](../../../../notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md)。
> 归档：2026-12-16

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261215-dsh-030-upgrade-assessment.md](261215-dsh-030-upgrade-assessment.md) | 全仓升级适配面逐项核查：P0 / P1 / P2 分诊、与迁移手册逐章对照、手册未覆盖的盲区取证 | 2026-12-15 |
