---
status: 已定性
opened: 2026-12-11
---

# 开发态借用 DSH 实验插件：开发者工具只在 `--debug`

> 状态：已定性 ｜ 立题：2026-12-11
> 问题：DSH 原生「开发者工具」能否只进本仓开发态、发行包保持零依赖？现有 `--debug` 接缝是否跑通、还差什么收口？
> 历史消费者：[`docs/guides/run-ops.md`](../../../../docs/guides/run-ops.md)（`--debug` 排障档）· [`docs/guides/dev-loop.md`](../../../../docs/guides/dev-loop.md)（dev overlay 索引）
> 产出的卡：[`261211-dev-only-experimental-isolation-hardening.md`](../../settled_issues/261211-dev-only-experimental-isolation-hardening.md)（已结）
> 结论：代码接缝已就绪且在默认预构建 `lib/` 模式下实测跑通（依赖 `dsh-app-boot` 对 `apps/cli` 依赖图的 BFS 注入，本仓零依赖）——`pnpm start -- --debug` 挂载开发者工具三件套与 `ui-trajectory`，发行包与普通启动均不含它们；同一插件页其余实验包本题不引入。深入挖掘技术支撑面后的三块工程收口（动态收集上游实验包封堵 4 条发布泄漏口、修复 `start.sh` + `instance.ts` 普通 `pnpm start` 静默复用 `--debug` 实例的账本 Bug、同步排障手册与 2026-11-29 note）已随产出卡全部落地结案。
> 归档：2026-12-11

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261211-dev-only-experimental-plugins.md](261211-dev-only-experimental-plugins.md) | 唯一正文：结论、取舍边界、实测验证、两处待收口清单与源码速查 | 2026-12-11 |
