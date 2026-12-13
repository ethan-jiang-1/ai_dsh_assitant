# Agent Note: Backlog 归档按池分治与 L0/L1/L2 物理代谢

Status: implemented

## Problem

在 AI 辅助高频开发节奏下，非权威过程池 `_backlog/_archive/` 在两周多（348 次提交）内膨胀至 687 个跟踪文件（占全仓跟踪文件半数以上），且暴露出三项结构性问题：

1. **按自然日时间窗清理失效**：归档缺陷全部产自近期高频迭代，`> 30` 天文件为零；单纯依赖时间窗口在长周期内难以削减热工作树噪音。
2. **索引表与工作树索引污染**：`.rgignore` 无法阻止 GitHub 文件树、IDE 索引与 `git ls-files` 扫描冷卡片，而单张归档索引表随规模线性增长并逼近 Gate 11 的 1 MiB 单文件上限。
3. **直接删除旧卡片会破坏四处耦合**：热工作树直接 `git rm` 会导致 Gate 15 的 `Next BUG ID` 水位回退、损坏 `_backlog/triggers.md` 或活跃入口引用的旧卡片、使 `README.md` 出现断链，并丧失按编号回溯历史根因的便捷入口。

## Decision

针对 `_backlog/_archive/` 落地 **L0（有界热窗工作树）+ L1（单一机读冷账本）+ L2（Git 历史对象库按需直达）** 三层物理代谢机制（操作规程与禁令门牌见 [`_backlog/_archive/AGENTS.md`](../../../_backlog/_archive/AGENTS.md)），且严格隔离、绝不触碰 `notes/` 与 `_backlog/` 活跃三池：

1. **五子池差异化策略（[`tools/maintenance/backlog-gc.ts`](../../../tools/maintenance/backlog-gc.ts)）**：
   - `fixed_bugs/`：按 BUG 数字编号倒序保留最新 60 张 + 活引用置顶卡；
   - `settled_issues/`：按文件名倒序保留最新 30 张 + 活引用置顶卡；
   - `research/`：按归档日保留 30 天内专题，且仅在显式传入 `--include-research` 时出树（出树后将一句话结论与切分父提交摘要写入账本与冷史表）；
   - `suspended_bugs/` 与 `suspended_issues/`：未闭环挂起双池默认豁免 GC。
   - **活引用 Fail-closed 置顶守卫**：`collectLiveArchivePins` 在规划前扫描全仓非归档 Markdown 中的相对链接与反引号路径，凡被 [`_backlog/triggers.md`](../../../_backlog/triggers.md)、[`_backlog/README.md`](../../../_backlog/README.md) 或其他活文档（含活跃索引页）引用的归档卡片/研究专题自动置顶保留。
2. **单一机读冷账本与单调守卫（[`_backlog/_archive/ledger.json`](../../../_backlog/_archive/ledger.json) · [`checks/gates/backlog-ledger.ts`](../../../checks/gates/backlog-ledger.ts)）**：
   - 账本以 `version: 1` 单源记录 `watermark.maxPrunedBugId` 与按批次递增的 `epochs[]`（每批记录切分前洁净 `parentSha`、各池数量、压缩闭区间 `bugIntervals`、已出树 `settledIssues` 及冷 `researchSummaries`，全量已出树集合在内存中由 `derivePrunedIds` 派生、不落盘存两份）；
   - 不新开第 17 条门禁也不新增仓根目录：将账本封闭 schema 校验、跨 `epoch` 互斥、盘上/冷账本互斥、BUG 水位线单调防回退（`max(diskMaxId, maxPrunedBugId)`）、`_backlog/triggers.md` 活链及归档子池 `README.md` 弟兄链接校核统一折入现有 Gate 15（[`checks/gates/docs-collab.ts`](../../../checks/gates/docs-collab.ts)），并在 Gate 16（[`checks/gates/notes.ts`](../../../checks/gates/notes.ts)）中放行 `_backlog/_archive/ledger.json`；
   - `--apply` 前强制校核 `_backlog/_archive/` Git 工作树洁净，避免把未提交的卡片直接删除后在 `parentSha` 中丢失原文；子池 `README.md` 仅列 L0 盘上文件（保留既有人工摘要并补全漏登项），同步附带 L1/L2 冷史入口。
3. **浅克隆独立与按需历史还原（[`tools/maintenance/backlog-history.ts`](../../../tools/maintenance/backlog-history.ts)）**：
   - 日常构建、类型检查、`pnpm test`、`pnpm verify`、`pnpm backlog:history -- --list` 100% 仅依赖 L0 + L1，对浅克隆（`--depth=1`）零依赖；
   - 需要考古原文时执行 `pnpm backlog:history <id>`：优先读取工作树 L0，不在盘时按 `ledger.json` 的 `parentSha` 经 `git ls-tree` + `git show` 还原完整原始内容（含研究专题 `--file` 子文件）；若本地缺失历史提交则给出明确拉取提示。

## Alternatives considered

- **工作树内新增 `_cold/` 子目录并用 `.rgignore` 软屏蔽**——否决。`.rgignore` 对 GitHub Web、IDE 索引、`git ls-files` 与仓库整体文件数无效，且未来删除 `_cold/` 仍要二次迁移。
- **按月拆分 `YYYY-MM/` 子目录**——否决。高频缺陷集中在同月内，按月既无法削减近期热窗，又会打散既有路径与索引表约定。
- **为每批归档创建独立 Git Tag 或 orphan 分支**——否决。`epochs[].parentSha` 直接共享仓库 packfile，对 `git fetch` 与远端 ref 零污染。
- **把 `notes/` 纳入按时间或数量配额的自动 GC**——否决。依据 [Note 伪门禁与配额归档否决](../../rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)，`notes/` 是语义决定的持久 ADR 记忆，只能通过 `agent-note-judgment` 人工/阶段体检决定留存或 sha256 封存。
- **照搬外仓的 `escapeStats` 90 天日桶与 `coveredRedirects`**——否决。本仓没有 `escape-rate` 探针与退休路径重定向覆写门禁，保持最小模型避免无消费方复杂度。

## Consequences

- `_backlog/_archive/` 工作树规模与索引表体积长期保持在常量有界热窗内，不再随开发周期单调膨胀；L1 冷账本以闭区间压缩维持数 KB 级恒定体积，同时通过 Gate 15 保住单调 BUG 编号与触发器活链。
- 代价是每次执行 `pnpm backlog:gc -- --apply` 前必须先将 `_backlog/_archive/` 的卡片变更提交为父提交锚点；若在 `--depth=1` 浅克隆环境下需读取已出树卡片正文，需先补拉对应 Git 提交历史（日常开发与 CI 校验不受影响）。

## Testing

- [`tests/checks/backlog-metabolism.test.ts`](../../../tests/checks/backlog-metabolism.test.ts)：覆盖 L1 `ledger.json` 封闭 schema 与跨字段不变量负控、Gate 15 单调水位线/盘上互斥/`triggers.md`/归档 `README.md` 校核、Gate 16 `OFF_LIMITS_ALLOWED` 正负控、`backlog:gc` 干跑/数字排序/活引用置顶/挂起池豁免/`--include-research`/脏树拒跑/幂等性，以及真实 Git 仓库 `gc` + `backlog:history` L0/L2 还原与浅克隆缺失提交提示；
- [`tools/maintenance/probe-gates.ts`](../../../tools/maintenance/probe-gates.ts)：登记反向对照探针 `gate-15-账本水位高于NextBugID`，并在隔离克隆中验证 Gate 15 真实捕获水位线与 `Next BUG ID` 漂移。
