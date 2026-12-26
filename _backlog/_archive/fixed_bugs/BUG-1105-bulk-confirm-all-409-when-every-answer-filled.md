---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M11]
---

# BUG-1105：逐项填完所有待拍板项后点「全部按默认确认」必然 409 报错

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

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

## 修好定义
- 值域：所有 pending 项都填了答案 → 只发逐项 answer、不发零项 bulk；部分填 → 逐项回答已填项 + 一次 bulk 回答剩余；全部留空 → 一次 bulk；1 项全填/留空同判。
- 表示：「全部按默认确认」= 已填答案逐项提交，未填项才交给 bulk 默认；host 对 0 pending 的 409 保持作为 stale 守卫。
- 时序：点击 → 逐项 await 成功后，仅当仍有未答项才发 bulk → 全部已填时不产生最终 409 / 错误 toast。
- 相反证据：`tests/client/action-board-and-native-ux.spec.ts` 中留空点击 `pending-all` 仍期望 bulk call 的测试保留；新增 `confirm all with every pending answer filled sends no zero-item bulk call (BUG-1105)`。
- 升维：客户端在循环中记录是否仍有未答项，只让 bulk 承担「未答项默认确认」；host 的 409 语义不放松，避免掩盖真实 stale。
- L1重构：`renderMatterPendingBlock` 的 all 按钮按 `hasUnanswered` 条件调用 bulk，删除无条件最终 bulk call。

## 修复关联
- 改动：`src/client/contract/cards.tsx` 的「全部按默认确认」循环记录 `hasUnanswered`，仅当存在未填答案时发送最终无 itemId 的 bulk answer。
- 红：`pnpm exec tsx checks/test/run.ts tests/client/ui-risk-and-concurrency-invariants.spec.ts` → 新增 BUG-1105 用例失败（全填后仍发第三次 bulk 请求）。
- 绿：同命令 → 96 passed（3 个 B5 client spec），含 `confirm all with every pending answer filled sends no zero-item bulk call (BUG-1105)`（全填 → 只发 i1/i2；部分填 → i1 + bulk；留空 → 既有 bulk 测试保持）。
- 兄弟面：`action-board-and-native-ux` 留空点击仍发 bulk 的测试与 `cabinet-ui-slots` 既有 pending 测试保持绿；host 0-pending 409 未改。
