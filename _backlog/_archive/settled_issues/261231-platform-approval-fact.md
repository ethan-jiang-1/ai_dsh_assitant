---
status: 已结
opened: 2026-12-31
---

# 推敲：把「plugin_manager 每个 action 都要审批」内化为 DSH 平台事实

> 立卡：2026-12-31 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent — `pnpm verify` 17/17；平台出处为上游 README

**问题与期望结果：** 上一张卡只把「别用 plugin_manager 巡检」写成维护约束，读者仍分不清这是本插件的特殊行为还是 DSH 平台事实。期望把来源、适用面与上游出处写进常驻入口与架构现态，让人不用记。

**当前情况：** 上游 `vendor/dsh/packages/boot/plugin-manager/README.md` 明确：`plugin_manager` 在 Standard/PTC/Creator 预设启用，每个 action（含 `list_plugins`/`list_bundles`）都要 `danger-full-access` 或单次批准；这是 DSH 原生工具契约，不是 `dsh-smart-assistant` 的行为。

**未决问题：** 无。

**最终情况：** `AGENTS.md`、`docs/architecture.md`、`docs/guides/run-ops.md`、quiet-runtime note 均已写明这是 DSH 平台行为（非本插件）并引上游 `plugin-manager` README；`pnpm verify` 17/17。

**下一步：** 已收口。

## 已知与未决

- 上一张卡 `261231-startup-approval-guard` 已完成启动引导修复；本卡只补「平台事实 vs 插件行为」的归属与出处。

## 方案与取舍

- 以 DSH 上游 README 为唯一出处；本仓只写现态结论并链过去，不复制大段。
- 不改 vendor、不改 profile。

## 验收标准

1. 常驻入口/架构/故障表/owner note 任一读处都明确：DSH 平台行为，非本插件。
2. 引用的上游 README 路径存在。
3. `pnpm verify` 绿。

## 切片台账

| 切片 | 状态 | 证据 |
|---|---|---|
| S1 平台事实内化 | 完成 | `AGENTS.md`、`docs/architecture.md`、`docs/guides/run-ops.md`、quiet-runtime note 均已标注并引上游 `plugin-manager` README |
| S2 验证与收口 | 完成 | `pnpm verify:fast` 17/17、`pnpm verify` 17/17；卡归档并同步双索引 |
