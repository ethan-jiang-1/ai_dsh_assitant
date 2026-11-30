# AGENTS.md —— Implemented Agent Notes

本目录的 note 描述**已发布的决定**。遵守格式与类目规则（[`../README.md`](../README.md)）；门禁 16 校验本目录特有的结构。

## 让 implemented note 与真实交付保持一致

路径、符号、默认值与机制，在改动它们的**同一次变更**里就地改准。就地重写过期事实；**不追加变更流水**。

当一条已落地 note 不太可能再指导未来工作时，按 [`agent-note-judgment`](../../.agents/skills/agent-note-judgment/SKILL.md) 冻结它的完整文件，而不是继续维护它。

## 这不是改写**决定**的许可

就地更新事实层面的实现。推翻决定或其理由，需要一条新 Agent Note 并互相链接；完全被取代的旧 note 只能按 [`../README.md`](../README.md) 的合并规则删除。

## 不属于这里的内容

- **验收流水与跑数**（测试套件数、行数、提交 SHA、CDP 截图路径、盲审裁决）——归收口卡与 `docs/testing.md`。
- **实现状态标注**（`已落地`、`待补`、切片编号 `S1..S5`）——状态会烂，代码与目录布局才是答案。
- **迁移计划与未来时态**——属于 `proposed/`；一旦落地就改写成现在时的事实。
