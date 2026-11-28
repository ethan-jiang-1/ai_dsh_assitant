# `notes/` —— 开发记忆、决策理由与负知识（V2）

> 收件时机与验证对账见 [`AGENTS.md`](AGENTS.md)；本文件拥有 **留存判据、生命周期目录与归档规则**。

## 〇、何时必须写 note（留存四判据）

代码与 `docs/` 说明系统**现在怎么做**；只有当未来改动容易触发以下四类错误之一时，才需要留下一篇 note 记录**为什么这样取舍**：

1. **走回已经否决的死路**（把曾被证伪或淘汰的方案重新带回来）；
2. **看着现代码自行编造动机**并朝错误方向重构；
3. **留下没人说得清保护什么的约束**（或误删一道仍在护盘的约束）；
4. **必须翻看 git 历史才能搞懂为什么**。

## 一、生命周期与四目录（Gate 16 校核）

- [`proposed/`](proposed/README.md)：尚未生效的跨切片提案（生效即改写为事实迁入 `implemented/`，被否即带一行原因迁入 `rejected/`）；
- [`implemented/`](implemented/README.md)：已落地且仍作为当前决策理由权威的持久笔记（文件名 `YYYY-MM-DD-topic.md`）；
- [`archived/`](archived/README.md)：已被新决定取代或不再具备未来决策价值的冻结历史笔记（保留 `状态：**implemented**`，并在状态行后补 `已归档：YYYY-MM-DD（一句理由）`）；
- [`rejected/`](rejected/README.md)：被证伪的路线与负知识复盘，防止重复踩坑。

## 二、规模与维护约定

- 保持目录扁平（单目录不超过 ~15 篇前不拆二级子目录）；
- 归档判定以**未来决策价值**为轴，不以时间或“做完了”为由批量归档（见 [note-archive-judgment](../.agents/skills/note-archive-judgment/SKILL.md)）；
- 归档或移动笔记时，在同一变更内修复全仓入链并跑通 `pnpm verify`。
