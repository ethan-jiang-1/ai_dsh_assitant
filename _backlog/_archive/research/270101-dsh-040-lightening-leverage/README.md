---
status: 已定性
opened: 2027-01-01
---

# DSH 0.4.0 产品适配复核：先守住默认，只验证中文召回

> 状态：已定性 ｜ 立题：2027-01-01
> 问题：DSH 0.4.0 相对 0.3.0 实际带来了哪些可借力的原生能力，能替换或减薄本仓哪些自研面；哪些新扩展点让后续定制与扩张更简单；哪些新机制能成为「循环滚动往前迭代」的抓手。
> 历史消费者：[自研域正当性的钉位触发行](../../../triggers.md)（0.4 钉位到期后的重评义务）、[升级 Note 的「第二波」未落地项](../../../../notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md)、[默认 Cabinet 与 power-user 的 0.4 边界](../../../../notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md)
> 产出的卡：—
> 结论：产品性质复核后，前一版把 `auxiliary-model` 接 DREAM 排 P0 的推荐已撤回——它不减少 DREAM 的三级主路由或状态机，只新增任务模型配置面，不符合默认产品的安静/隐私优先定位。本轮最可靠的采用策略是**守住 D1–D3、零代码动作**；唯一产品级验证候选是 `session_recall` 的中文召回，且先量测现有缺口，再决定是否重开 D2 接入 `session-search`（补 header/白名单/分类适配后净代码收益仍不成立，价值只在召回质量）。长期原则是产品/框架作者/开发者分开，新产品通用机制用 DSH 原生 seam，领域政策与状态留 core，不做大迁移。
> 归档：2027-01-01

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [270101-dsh-040-feature-delta.md](270101-dsh-040-feature-delta.md) | 0.3.0-rc.4 → 0.4.0-rc.2 的功能增量盘点：新包、新默认行、升级指南与文档增量 | 2027-01-01 |
| [270101-dsh-040-borrow-map.md](270101-dsh-040-borrow-map.md) | 本仓自研域与 0.4 原生能力的重叠面、可借力边界与维持自研的缺口 | 2027-01-01 |
| [270101-dsh-040-extension-and-iteration.md](270101-dsh-040-extension-and-iteration.md) | 0.4 的扩展点、适配层减薄面与滚动迭代机制 | 2027-01-01 |
| [270101-dsh-040-ui-primitive-borrow.md](270101-dsh-040-ui-primitive-borrow.md) | 客户端自建 UI 原语与 0.4 `ui-primitives` 的替换面评估 | 2027-01-01 |
| [270101-dsh-040-product-fit-review.md](270101-dsh-040-product-fit-review.md) | 按产品性质对上一版推荐的红队复核：撤回 `auxiliary-model` P0、`session-search` 中文召回验证条件与修正优先级 | 2027-01-01 |
| [270101-dsh-040-lightening-options.md](270101-dsh-040-lightening-options.md) | 按产品性质复核后重写的汇总：修正后的采用策略与不借清单 | 2027-01-01 |

> 交互式决策页（HTML 资产，v2 修正版）：[270101-dsh-040-lightening-brief.html](270101-dsh-040-lightening-brief.html)

> 材料是原始研究记录；最终采用策略以[产品性质红队复核](270101-dsh-040-product-fit-review.md)与[修正版汇总](270101-dsh-040-lightening-options.md)为准。前一版把 `auxiliary-model` 列 P0 的推荐已撤回。
