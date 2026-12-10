---
status: 已定性
opened: 2026-12-10
---

# 定制显性化与双包接缝：把 packages/ 收敛成 AI Coding Agent 一眼能懂的基础建设

> 状态：已定性 ｜ 立题：2026-12-10 ｜ 归档：2026-12-10
> 问题：① `cabinet-core` / `dsh-smart-assistant` 双包物理接缝是否过度设计、边界是否清晰？② 定制化如何对 AI Coding Agent 显性、简单、少触面？③ 钉住的 `vendor/dsh`（`dsh-v0.2.2-rc.5`）原生能力还有哪些未被利用、哪些自研域其实有原生等价物？
> 历史消费者：[261210 双包接缝与定制显性化收口卡](../settled_issues/261210-package-seam-and-customization-surface.md)
> 产出的卡：[261210 收口卡](../settled_issues/261210-package-seam-and-customization-surface.md)（方案乙已全量落地结卡；两轮评审与 S1–S4 证据见卡 `## 评审记录` / `## 切片台账`）
> 结论：①「自研过多」不成立——七域 4 部分等价 / 3 已证缺口，原生承重已充分，剩余仅少量有条件补强；② 过度的是**包级物理接缝**（唯一运行时消费者 = 假想接缝），模块级 core 接口真且深应保留；席位数据定制已高度显性，真缺口在代码导航 + 机器可读 schema + 治理歧义；③ 简化分三档（甲显性化补强零结构风险 / 乙单包合并有界结构重构 / 丙镜像净化），结构重构以金样零 diff + 负控仍红为验收。详见[综合材料](261210-synthesis-and-options.md)。agent 独立质量评审（~65 引用抽查零错引）findings 与逐条修订见[收口卡评审记录](../settled_issues/261210-package-seam-and-customization-surface.md)。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261210-dsh-native-capability-map.md](261210-dsh-native-capability-map.md) | 钉住上游原生定制/扩展能力清单，逐域对照本仓自研（原生等价 / 部分 / 已证缺口） | 2026-12-10 |
| [261210-two-package-seam-audit.md](261210-two-package-seam-audit.md) | 双包真实边界证据：导入图、镜像对厚度、删除测试、第二消费者核查与定制任务触面走查 | 2026-12-10 |
| [261210-synthesis-and-options.md](261210-synthesis-and-options.md) | 三原则逐条裁决 + 三档简化候选方案 + 回归安全策略（综合两份审计） | 2026-12-10 |
| [261210-explicitness-assets-draft.md](261210-explicitness-assets-draft.md) | S2 显性化资产待生产草稿（定制技能全文 + 规则6改法 + JSON Schema 规格），研究阶段不落地活仓库 | 2026-12-10 |
