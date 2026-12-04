---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-227：「记忆与成果」搜索框漏筛冲突/待确认提案/到期待复审三区，且逾期承诺在两块列表重复出现

> 严重级别：P2（用户输入搜索词后界面仍满屏显示不相关的待裁决冲突、待确认提案和逾期条目；日常浏览同一条逾期承诺被同时渲染两次）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore.mjs`）：
   - 进入左栏「记忆与成果」，在右上角搜索框输入完全不匹配的关键词 `不存在的关键词XYZ`；
   - DOM 实测结果：`{"conflictsVisibleUnderUnmatchedSearch":true,"proposalsVisibleUnderUnmatchedSearch":true,"overdueVisibleUnderUnmatchedSearch":true}`——「待你裁决的记忆冲突」「待确认的新记忆」「到期待复审」三个区块纹丝不动全部保留。
2. 清空搜索框后统计页面中的逾期承诺 `cmt-dirty-overdue`：
   - 顶部「到期待复审」渲染 `dsha-overdue-cmt-dirty-overdue`（`overdueCards: 1` 及以上）；
   - 下方「承诺待办与定时提醒」同时又渲染一条 `dsha-commit-cmt-dirty-overdue`（`commitRowsWithSameId: 1`），同一条逾期承诺一屏出现两次（且下方卡片显示过期的蓝标签而无操作按钮）。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L109-L162)：
  - `matchText` 只被应用在 `USER.md` / `shared/MEMORY.md` / `commitmentRows` / `filteredSchedules` / `filteredArrivals` / `filteredDeliverables` 上，而 `pendingConflicts`（第 137 行）、`pendingProposals`（第 141 行）与 `overdueCommitments(...)`（第 146 行）完全未经过 `matchText` 过滤；
  - 第 109 行 `commitmentRows` 仅过滤 `row.status !== 'cancelled'`，未排除已进入第 146 行「到期待复审」队列的逾期 `open` 项（且第 146–149 行每次渲染还重复调用了 3 次 `overdueCommitments(...)`）。

## 复现

1. 打开含 pending 冲突、pending 记忆提案与逾期承诺的「记忆与成果」面板。
2. 观察页面：同一条逾期承诺同时出现在「到期待复审」与「承诺待办与定时提醒」两处。
3. 在搜索框输入任意不存在的字符串（如 `不存在的关键词XYZ`），观察上面三块告警区域是否被过滤。

## 修复方案（候选，未选定）

- **方案 A**：在 `memory-hub-panel.ts` 中对 `pendingConflicts`（按 `existingClaim`/`proposedClaim`/`targetFile`）、`pendingProposals`（按 `bullet`）与 `overdue`（按 `text`/`quote`）统一接入 `matchText`，同时从下方「承诺待办与定时提醒」排除已上墙「到期待复审」的逾期项（代价：搜索命中为 0 时三区自然隐藏；若希望冲突告警始终置顶不受搜索影响，可仅对提案和逾期接入过滤，保留冲突并标明）。
- **方案 B**：将「到期待复审」作为「承诺待办与定时提醒」卡片顶部内置高亮区而非独立重复渲染两遍，同时统一走 `matchText`（代价：需小幅调整区块 DOM 结构和对应 `data-testid`）。

## 修好定义

- `memory-hub-panel.ts` 对 `pendingConflicts`、`pendingProposals` 与 `overdueCommitments` 全部接入 `matchText` 搜索过滤；单次计算 `overdue` 并将已进入「到期待复审」队列的 ID 从下方「承诺待办与定时提醒」列表排除。
- 回归测试证明：不匹配搜索词隐藏三区，且同一逾期承诺仅在「到期待复审」出现一次。

## 验收证据

- [memory-hub-panel.ts](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 与 [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)：单次计算 `overdueCommitments` 并在下方 `commitmentRows` 排除 `overdueIds`，同时搜索过滤 `pendingConflicts` / `pendingProposals` / `overdue`。
