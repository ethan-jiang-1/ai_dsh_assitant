# methods/ · 本仓专有方法索引

通用研发流程（需求澄清、原型、规格拆解、TDD、根因排查、代码审查、复盘、Agent 文档撰写）直接调用全局已安装的 Matt Pocock 技能（桥接表见根 [`AGENTS.md`](../../AGENTS.md)）。本目录只保留两篇无法被通用技能替代的本仓专有方法，用英文供 agent 执行；状态机、授权与收口守卫归 [`_backlog/AGENTS.md`](../AGENTS.md) 与 [`_backlog/README.md`](../README.md)。

| 当前情况 | 本仓方法 | 配合的全局技能 |
|---|---|---|
| 已有活跃缺陷卡（单卡或同机制成批），需从 `排查中` 走到 `已修` | [bug-to-fix.md](bug-to-fix.md) | `diagnosing-bugs`、`tdd` |
| 问题结论已明确，需路由至 work / memory 下游与负知识检视 | [issue-to-note.md](issue-to-note.md) | `grilling`、`to-spec`、`tdd` |

**依赖方向（单向）**：`_backlog/ → notes/ ← docs/`。须被 `docs/`（含 `contracts/`）长期引用的结论或复盘，关单前须先提炼进 `notes/`；验收证据与切片台账留在 `_backlog/`，不回灌 `notes/`。
