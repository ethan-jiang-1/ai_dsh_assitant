---
status: 已定性
opened: 2026-12-11
---

# 只在开发态挂载 DSH 原生实验插件（Developer tools / Computer use）：两条目真身与 dev-only 接法

> 状态：已定性 ｜ 立题：2026-12-11
> 问题：设置页「实验」里的 Developer tools 与 Computer use 能不能只进本仓开发/测试态用起来，而发布物对它们零依赖？本仓现有的 dev overlay 接缝够不够用、缺什么、怎么守。
> 消费者：[`docs/guides/dev-loop.md`](../../../docs/guides/dev-loop.md)（dev 装配说明的待补章节）· [`docs/guides/run-ops.md`](../../../docs/guides/run-ops.md)（`--debug` 排障档）· [`tools/dev/README.md`](../../../tools/dev/README.md)
> 产出的卡：—
> 结论：两个条目分别是 DSH 官方 bundle `@deepseek-ai/dsh-experimental-inspector-profile` 与 `@deepseek-ai/dsh-cua-bundle`，都只是「若干包 + 一段 patch」；本仓 `tools/dev/overlays/debug.overlay.yml` 已经把前者的三个包原样挂上（`--debug` 时注入），CUA 一行没挂。所以「开发态可用」的正确做法不是装插件，而是在 dev-only overlay 里按官方 patch 原样插行；「发布不依赖」目前靠「核心 patch 没人加」，**不是**靠门禁——Gate 8 是硬编码 denylist，这六个实验包都不在里面，需要补一条正向断言。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261211-dev-only-experimental-plugins.md](261211-dev-only-experimental-plugins.md) | 真身定位、现有接缝盘点、缺口与建议落法、风险 | 2026-12-11 |
