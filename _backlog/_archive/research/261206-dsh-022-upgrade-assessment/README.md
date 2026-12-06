---
status: 已定性
opened: 2026-12-06
---

# DSH 0.2.1 → 0.2.2 升级评估：全局 DSH 升级时机与本仓适配障碍深度摸底

> 状态：已定性 ｜ 立题：2026-12-06
> 问题：① 是否应立刻将全局 `dsh` 升至 `0.2.2-rc.5` 以提升维护判断精度；② 将 `vendor/dsh` 与本仓代码从 `dsh-v0.2.1-rc.5` 升至 `dsh-v0.2.2-rc.5` 是否轻松、存在哪些真实障碍（含未写在迁移手册摘要里的深层暗雷）、以及升级后对 `0.2.1` 兼容性的取舍。
> 历史消费者：[`261206-upgrade-dsh-022.md`](../../settled_issues/261206-upgrade-dsh-022.md)（升级实施收口卡，已结案归档）；同步服务 [`../../../triggers.md`](../../../triggers.md) 中两条随 `pnpm sync-dsh` 触发复核的条目（已复核保留）。
> 产出的卡：[`261206-upgrade-dsh-022.md`](../../settled_issues/261206-upgrade-dsh-022.md) · [`BUG-445`](../../fixed_bugs/BUG-445-paused-schedule-duplicate-and-orphan.md) · [`BUG-446`](../../fixed_bugs/BUG-446-sync-agent-effort-self-lockout.md) · [`BUG-447`](../../fixed_bugs/BUG-447-permission-slash-command-leak-and-probe-false-green.md) · [`BUG-448`](../../fixed_bugs/BUG-448-eval-sdk-engine-leaks-root-coding-tools.md) · [`BUG-449`](../../fixed_bugs/BUG-449-ssrf-ipv6-transition-prefixes.md)
> 结论：① 全局 `dsh` 与分支 `feat/upgrade-dsh-0.2.2` 的 `vendor/dsh` 均已推进至 `0.2.2-rc.5`（`9c2670d3bc`）；新交付包正式断代升至 **`0.3.0`**（`DSH >= 0.2.2-rc.5 <0.3.0-0`、`Node >= 24.9.0`），放弃同包兼容 `0.2.1`。② **经 145 篇指南静态对账 + 升 pin 后全量 `tsc`/`vitest`/`verify:fast` 真机实测 + Owner 对抗排雷**，生产源码仅 5 个宿主文件 14 处编译报错（`cabinet-core` 与 `src/client/**` 零报错，`pnpm build` 直接退出 0），并完整捕获全部隐性增量：`ctx.tools.execute` 批量化（7 测试文件 134 处）、`vitest.config.ts` 双 React 冲突、`Cordis LoggerLevel` 枚举修复（`WARN=1/INFO=2`）、`tools.restrict()` 未知工具名抛错约束、`ui-agent-team` 注入输入框控件污染、`skill-office` 向无 Shell 幕僚污染注入 Python 技能、`headless` 需禁 `tool-agent-team`、`morning-brief/SKILL.md` 工具名更新、以及 `publish.mjs` 根/包版本对齐。③ 全 5 切片彻底迁移与迁移后探索修复（`BUG-445`–`BUG-449`）已随主卡 [`261206-upgrade-dsh-022.md`](../../settled_issues/261206-upgrade-dsh-022.md) 全量落地结案，持久架构边界升格为 [2026-12-06-dsh-022-migration-and-boundaries.md](../../../../notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md)。
> 归档：2026-12-07

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261206-dsh-022-upgrade-assessment.md](261206-dsh-022-upgrade-assessment.md) | 全仓三轮深度法医评估报告：145 篇升级指南分诊、6 维源码对账、P0-1/2/3 闭环设计证明，以及升 pin 后真编译/真 Vitest/真门禁实测校正与受影响文件全清单 | 2026-12-06 |
