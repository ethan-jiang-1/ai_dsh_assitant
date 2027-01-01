---
status: 已定性
opened: 2027-01-01
---

# DSH 0.3.0-rc.4 → 0.4.0-rc.2 升级迁移：先保插件可运行，再收口宿主边界

> 状态：已定性 ｜ 立题：2027-01-01
> 问题：本仓从 `dsh-v0.3.0-rc.4` 升到 `dsh-v0.4.0-rc.2` 时，哪些上游破坏面会命中 `dsh-smart-assistant` 的宿主、客户端、组合补丁与发布载体？怎样在不改只读 `vendor/dsh`、不保留双版本分支的前提下，先恢复插件安装与运行，再完成版本断代、测试与文档收口？
> 历史消费者：[270101-upgrade-dsh-040-rc2.md](../../settled_issues/270101-upgrade-dsh-040-rc2.md)（升级实施与收口卡，已结案归档）
> 产出的卡：[270101-upgrade-dsh-040-rc2.md](../../settled_issues/270101-upgrade-dsh-040-rc2.md)
> 结论：升级是跨 minor 硬断代（`engines.dsh >=0.4.0-rc.2 <0.5.0-0`、包 `0.6.0`）；P0 为引擎预检、LLM 类型图/门禁、3 处 Workspace v3 测试字段与根 workspace 的 pi-ai 1.9→1.11 锁；P1 为 colon 关联键、死 workflow 清理、新 base 行审阅与门禁；`session_recall` 保留 `sessionQuery`。主人已拍板：标题固定 `primary`、关闭 Web 两行产品遥测、默认关闭 `session-environment`；D4 记录 Workspace 主目录编辑限制，D5 保留本地搜索索引。实施已落地：pin `dsh-v0.4.0-rc.2`（`29eacede`）、包 `0.6.0`，`pnpm check` 235 文件 1952/1952 + 17/17，e2e 12/12，release/upgrade/pack-parity/compat-matrix/export-dist 全绿，升级卡已结。
> 归档：2027-01-01

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [270101-dsh-040-host-runtime-impact.md](270101-dsh-040-host-runtime-impact.md) | 宿主运行时 API 命中面与适配清单 | 2027-01-01 |
| [270101-dsh-040-client-composition-impact.md](270101-dsh-040-client-composition-impact.md) | 客户端、默认组合与闭集雷达差异审计 | 2027-01-01 |
| [270101-dsh-040-migration-plan.md](270101-dsh-040-migration-plan.md) | 全仓迁移计划：优先级、切片、验证与回滚 | 2027-01-01 |
| [270101-dsh-040-issue-draft.md](270101-dsh-040-issue-draft.md) | 候选 issue 草案（已 promote 为活跃卡；研究期历史材料） | 2027-01-01 |
