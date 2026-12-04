# AGENTS.md —— Proposed Agent Notes（待显式评审提案）

> 本目录是**提案层常驻宪章**：条目清单 = 目录树（`notes/proposed/{class}/`），空目录合法（保留 `.gitkeep`），绝不建集中 `INDEX.md`。

## 时态与职责

**将来。** 本目录只放「实施前需要显式评审、且范围 / 真实备选 / 验收标准已成形」的持久决定 RFC。它不是普通执行任务的前置队列（推敲与切片台账住 `_backlog/issues/`），也不是已落地记录。

## 格式与边界

- 遵循 [`../README.md`](../README.md) 与门禁 16：前四行精确为 `# Agent Note: <标题>` / 空行 / `Status: proposed` / 空行；正文以 `## Problem` 起首，必含 `## Proposal`、`## Alternatives considered`、`## Acceptance criteria` 与 `## Risks`。
- **提案成立 ≠ 实施授权**：未批准的提案不指导生产实现；工作进度与验证流水不回灌本目录，留在关联收口卡。

## 毕业与退场（绝不归档 `proposed/`）

- **批准并交付 → 毕业进 `implemented/{class}/`**：同变更把 `Status:` 改为 `Status: implemented`，**将正文彻底改写为现在时的已交付事实**（删除 `## Proposal` / `## Plan` / `## Acceptance criteria` 等提案期标题与行内计划体词，把计划与风险折进 `## Decision` / `## Consequences` / 现在时 `## Testing`），并在所属活拥有者文档补上入链（Gate 16 `noteOwnerProblems` 守卫）。只改路径不改正文不是毕业。
- **被否决且具防复犯价值 → 移入 `rejected/{class}/`**：在 `Status:` 行补一句话否决原因（并在正文保留或补充可观察的 `## 重启条件`），同时在所属活 `docs/` 域文档挂出短链接指针（遵守 [`../rejected/AGENTS.md`](../rejected/AGENTS.md)）。
- **过时且无防复犯价值 → 直接删除**：`proposed/` 永不进 `archived/`。
