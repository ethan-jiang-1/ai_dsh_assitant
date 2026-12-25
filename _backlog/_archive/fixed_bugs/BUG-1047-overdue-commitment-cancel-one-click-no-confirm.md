---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M5, M11]
---

# BUG-1047：到期待复审区「作废」一键即取消，普通承诺同操作需二次点击

> 严重级别：P1（破坏性操作确认口径不一致：到期待复审区「作废」一次点击即发 cancel，普通承诺行同操作先 arm「再次点击作废」；误点即取消一条承诺，且取消是终态）｜发现：2026-12-25（Round-8 对抗审计 · r8-client-projection）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
组件探针渲染 `CommitmentLedgerSection`：一条 2020 到期的 open 承诺（overdue 区）+ 一条 2099 到期的 open 承诺（普通区）；分别点 `dsha-overdue-cancel-*` 与 `dsha-commit-cancel-op-*` 记录请求次数与按钮文案。

## 现象与现场证据
```
PROBE-F overdue one-click posts: [{"action":"cancel","id":"od1"}]
PROBE-F normal after 1 click, posts: [{"action":"cancel","id":"od1"}] | label: 再次点击作废
PROBE-F normal after 2 clicks: {"action":"cancel","id":"n1"}
```

## 根因（读码确认）
`client/contract/cards.tsx:726-728` 的 overdue 渲染分支直接 `runCommit(commitmentsOp cancel)`，没有 `cancelArm` 状态；对照 `:754-758` 的普通行分支有 `cancelArm` 二次确认。两者同文件相邻两段 JSX 分叉。`core` 的 commitments 取消状态为终态。

## 复现
1. `shared/commitments.md` 有到期未结的承诺 → 打开「例行事务」/「进展与成果」。
2. 到期待复审区点「作废」→ 立刻取消（无二次点击）。
3. 普通承诺行点「作废」→ 首次只 arm，第二次才发请求。

## 修复方案（候选，未选定）
- 方案 A：overdue 分支复用 `cancelArm`（第一次仅 arm + toast），与普通行一致。代价：小。
- 方案 B：抽共享 `CancelCommitmentButton`，两处同源。代价：小。
- 方案 C：取消改为可撤销 toast（保留 `cancelArm` 也保留）。代价：中。

## 修好定义
- 值域：overdue 行首次点击只 arm（0 post、文案「再次点击作废」），第二次才 `{action:'cancel',id}`；普通行同样。`tests/client/ux-invariants-contracts.spec.ts` 的「overdue commitment cancel arms on the first click and cancels only on the second」覆盖。
- 表示：抽出 `cancelCommitment(id, okMsg)` / `cancelCommitLabel(id)`，overdue 与普通行共用同一确认状态机。
- 时序：破坏性操作二次确认时序在 overdue 与普通行一致。
- 相反证据：旧 overdue 分支直接 `runCommit(cancel)`；无测试要求 overdue 一键取消。
- 升维：确认口径必须共享 helper，不能相邻 JSX 分叉。
- L1重构：`cards.tsx` 的承诺取消按钮统一走 `cancelCommitment`/`cancelCommitLabel`。
