---
status: 排查中
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M11]
---

# BUG-1105：逐项填完所有待拍板项后点「全部按默认确认」必然 409 报错

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：排查中

## 抓法
- 静态审计（2026-12-27）：读 `client/contract/cards.tsx:210-225` 的 `renderMatterPendingBlock` 的「全部按默认确认」循环，及 `host/matter-coordinator.ts:436-442`（`pendingItems.length===0` → CONFLICT 409）、`:468-480`（逐项 answer 会把该项从 pendingItems 移除）。

- 2026-12-27 真浏览器复核：在隔离 run home 里把事项的 pendingItems 置为两条 reply-source 项（pending_confirm），点「全部按默认确认」→ 两项逐项 answer 成功、pending 清空，随后 `http 409 .../api/cabinet.matter`，页面 toast「当前状态已发生变化，请刷新后再试。」；state 为 turned。

## 最早可拦截层
- 层：client happy-dom：挂 `renderMatterPendingBlock`（tests/client 已有 `answerMatterPendingItems` 假 store 的样板），matter 给 2 个 pendingItems；给两个 input 都填值 → 点 `*-pending-all-<matterId>`；断言不发零项 bulk call / 不出现 409 错误。另 host 对 0 项 bulk 的 409 可保留。

## 现象与现场证据
- `cards.tsx:214-219`：循环只对**非空** `answers[...]` 逐项 `answerMatterPendingItems({matterId,itemId,answer})`，循环结束后**无条件**再 `await store.answerMatterPendingItems({ matterId })`。
- 每项 answer 会 `pendingItems = remaining`（matter-coordinator.ts:468 起）；最后一项 answer 之后 pendingItems 为空 → 最后 bulk 请求（无 itemId）走到 `:441` 的 `if (items.length===0) throw 409 has no pending items to answer.`。
- 该 Promise 被 `run(...)` 捕获 → toast 错误文案（`fmtErr`）：「当前状态已发生变化，请刷新后再试。」。用户明明已经逐项填完并成功 → 却以错误收场。

## 根因（读码确认 / 假设）
逐项把 pendingItems 答空后，仍无条件发一次无 itemId 的 bulk answer；host 对 `pendingItems.length===0` 抛 409。

## 复现
1. 找一个有 ≥1 个 pendingItems 的 matter（进展与成果或回合尾部事项卡）。
2. 把**所有** pending 输入框都写上自己的决定（例如 2 个都填）。
3. 点「全部按默认确认」。
4. 实际：各 item answer 成功，pending 清空，但随后报 409 错误 toast（`当前状态已发生变化，请刷新后再试。`）；期望：全部按你填的值答完即成功。

## 修复方案（候选，未选定）
- 方案 A（最小）：循环里如已答过所有项（或剩 0 项），就**不**再发 bulk call；统计「有未答项」才发。
- 方案 B：host 对 0 pending 的 bulk answer 幂等返回成功；但这样会掩盖别处的 stale 409，需评估。方案 A 在 client 更精确。
