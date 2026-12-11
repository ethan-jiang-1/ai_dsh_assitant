---
status: 已定性
opened: 2026-12-11
---

# 只在开发态挂载 DSH 原生实验插件（Developer tools / Computer use）：两条目真身与 dev-only 接法

> 状态：已定性 ｜ 立题：2026-12-11
> 问题：设置页「实验」里的 Developer tools 与 Computer use 能不能只进本仓开发/测试态用起来，而发布物对它们零依赖？本仓现有的 dev overlay 接缝够不够用、缺什么、怎么守。
> 消费者：[`docs/guides/dev-loop.md`](../../../docs/guides/dev-loop.md)（dev 装配说明的待补章节）· [`docs/guides/run-ops.md`](../../../docs/guides/run-ops.md)（`--debug` 排障档）· [`tools/dev/README.md`](../../../tools/dev/README.md)
> 产出的卡：—
> 结论：两个条目分别是官方 bundle `@deepseek-ai/dsh-experimental-inspector-profile` 与 `@deepseek-ai/dsh-cua-bundle`。Developer tools 三行已经在 `tools/dev/overlays/debug.overlay.yml`，`pnpm start -- --debug` 注入；CUA 三行未挂。把官方三行原样贴进 overlay、同时保持 `preset-ptc` 禁用，CUA 工具不会挂到任何 agent：`installCua` 只在 `composedPreset === config.agentPreset`（默认 `ptc`）或 `agentPreset: false` 时注册。发布侧核心与 headless patch 都没有这些包，但 Gate 8 的 denylist 只扫 `cordis.patch.yml`，且不含这六个包名；单靠 `@deepseek-ai/dsh-experimental-` 前缀也漏掉 `@deepseek-ai/dsh-computer-use` 与 `@deepseek-ai/dsh-cua`。机制对照见第二份材料。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261211-dev-only-experimental-plugins.md](261211-dev-only-experimental-plugins.md) | 真身定位、现有接缝盘点、缺口与建议落法、风险 | 2026-12-11 |
| [261211-experimental-vs-homegrown.md](261211-experimental-vs-homegrown.md) | 源码机制：CUA 的 agentPreset 门、检查器槽位、自研诊断面对照、Gate 8 扫描范围 | 2026-12-11 |
