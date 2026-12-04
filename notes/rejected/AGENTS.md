# AGENTS.md —— Rejected Agent Notes（防复犯否决记忆）

> 本目录是**否决层常驻宪章**：条目清单 = 目录树（`notes/rejected/{class}/`），绝不建集中 `INDEX.md`。

## 时态与职责

**过去。** 本目录只放「被认真考虑后明确否决、且其理由仍能挡住一次诱人重犯」的方案。它不是垃圾桶、不是延后池（延后条件进 `_backlog/triggers.md`），也不是归档层（`archived/` 只收已实现的历史决定）。本目录的读者是「差点又要重提同一条错路的人」。

## 进门两条（必须同时满足）

1. **方案被明确否决**（经用户拍板，或经源码核验 / 实机试跑 / 实验数据证伪）；
2. **不了解这段历史的人极可能再次提议同一路线**（高复发诱惑）。

只满足第 1 条不进本目录：单次决定内部输掉的局部备选留在对应 `implemented/` Note 的 `## Alternatives considered`；不具防复犯价值的提案直接删除。

## 格式、挂链与防漂移边界

- 遵循 [`../README.md`](../README.md) 与门禁 16：前四行精确为 `# Agent Note: <标题>` / 空行 / `Status: rejected — <一句话原因>` / 空行；正文以 `## Problem` 起首，必含 `## Proposal` 与 `## Alternatives considered`，并强烈建议单列 `## 重启条件`（可观察的重新评估前提）。
- **必须有活 `docs/` 入链**：每篇活跃 `notes/rejected/` 必须由至少一份活 `docs/` 域文档（`docs/architecture.md`、`docs/policy.md`、`docs/testing.md`、`docs/AGENTS.md`、`docs/contracts/*.md`、`docs/guides/*.md`）原地用极短链接指针挂出，由 Gate 16 `noteOwnerProblems` 机械守卫（自身出链、Note 互链、技能样例表与 `_backlog/` 卡片均不算）。
- **不链接可搬家的 `_backlog/` 文件**：正文可点名概念、源码符号、稳定 `docs/` 合同与 `notes/implemented/`，绝不写指向 `_backlog/issues/`、`_backlog/research/` 或 `_backlog/_archive/` 的易失效相对链接。

## 阅读契约与复活 / 退役三态闭环

阅读本目录任意条目时，**先读 `Status:` 裁决与 `## 重启条件`**：条件未出现就不要重提；一旦新工作触发重启条件，或阶段收口全量体检发现环境已变，按以下三态处置：

1. **全盘复活**（重启条件满足，整条路线正式落地）：新 `implemented/` Note 吸收本条目全部独有负知识与演进上下文 → 删除本 `rejected/` 文件 → **Gate 13 立即在原挂靠的活 `docs/` 合同页翻红** → 同变更把合同页指针替换为新 `implemented/` 链接；
2. **部分 / 条件轨复活**（如受控子轨落地，但主通道或高风险轨仍否决）：收窄本条目的 `Status:` 裁决与剩余禁区边界、与新 `implemented/` 双向互链，并同步更新活 `docs/` 合同页的一句话边界指针，杜绝两份说法打架；
3. **过时失效**（平台或架构前提已根本变化，该方案不再构成可信诱惑）：直接删除本 `rejected/` 文件 → Gate 13 自动在活 `docs/` 合同页翻红 → 同变更摘除该合同指针。
