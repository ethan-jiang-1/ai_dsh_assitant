---
status: 已定性
opened: 2026-12-11
---

# 开发态借用 DSH 实验插件：开发者工具只在 `--debug`

> 状态：已定性 ｜ 立题：2026-12-11
> 问题：开发者工具能不能只进本仓开发态，发行物对它零依赖？现有 dev overlay 够不够用、缺什么、怎么守。
> 消费者：[`docs/guides/dev-loop.md`](../../../docs/guides/dev-loop.md)（dev 装配说明的待补章节）· [`docs/guides/run-ops.md`](../../../docs/guides/run-ops.md)（`--debug` 排障档）· [`tools/dev/README.md`](../../../tools/dev/README.md)
> 产出的卡：—
> 结论：开发者工具已经只在 `pnpm start -- --debug` 挂上，发行包里没有。还差排障手册改成这条命令，以及门禁名单真的拒绝检查器这三件进入发行 patch。同一页上其余实验插件这题不碰。展开见 [261211-what-we-are-doing.md](261211-what-we-are-doing.md)。冷读这题先读 [261211-context-for-review.md](261211-context-for-review.md)。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261211-context-for-review.md](261211-context-for-review.md) | 冷读入口：已锁决定、现行接缝、手册原句、请审阅者回答的问题 | 2026-12-11 |
| [261211-what-we-are-doing.md](261211-what-we-are-doing.md) | 要干什么、插件页全表、我们原来的排障档 | 2026-12-11 |
| [261211-dev-only-experimental-plugins.md](261211-dev-only-experimental-plugins.md) | 开发者工具的真身、现有接缝、缺口与门禁 | 2026-12-11 |
| [261211-experimental-vs-homegrown.md](261211-experimental-vs-homegrown.md) | 检查器槽位、自研诊断面对照、Gate 8 扫描范围 | 2026-12-11 |
