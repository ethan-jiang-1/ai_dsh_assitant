---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M9]
---

# BUG-1103：DREAM 运行中点「现在整理」的 force 在排队时丢失，due 评估退化为 unchanged_since_last_run

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

## 抓法
- 静态审计（2026-12-27）：读 `dream-coordinator.ts:254-290`（active run 时的排队分支）、`core/types.ts:510-517` 的 `DreamPendingRequest`、`core/dream/policy.ts:184-196` 的 manual due 判定；对照 `dream-tab.tsx:281` 发的 `{action:"run",force:true}`。

## 最早可拦截层
- 层：host DREAM 并发 spec：active run 未结束时再 `requestDream("manual", {force:true})` → 等 active 结束 → 断言最终确实再跑一轮（或至少报告 skipped 原因）。现有代码用 `pendingRequest` 跨轮，不用真等周三天的墙钟。

## 现象与现场证据
- `dream-coordinator.ts:268-283`（activeRunPromise !== undefined 分支）写 `pendingRequest` 时只拷 `requestId/requestedAt/trigger/reason`，**不存 `force`**（`DreamPendingRequest` 类型也没有 force）。
- active run 结束时 `dream-coordinator.ts:643-652` 以 `state.pendingRequest.trigger` 重新 `requestDream(trig)`（无 opts）→ `evaluateDreamDue` 对 manual 只有在 `force===true || changed || lastDeepRunAt===undefined` 才 due（`policy.ts:188-192`）。active run 刚更新了 fingerprint → `skipped:true, reason: unchanged_since_last_run`。
- 后果：用户在另一个 tab（或刚跑完时）点「现在整理」→ API 200 queued:true → 实际被静默丢掉。

## 根因（读码确认 / 假设）
排队分支构造的 `DreamPendingRequest` 不带 `force`（类型也没有该字段），active 结束后按 pending trigger 重评估 due 时指纹未变 → skipped。

- 复核更正（2026-12-27）：BUG-810 的 `pendingManual` bypass（`if (!due.due && !pendingManual)`）让 queued manual 即使 due=false 仍会启动，因此原报「被 skipped」不成立；确认的缺陷是 `force` 未随 pending 持久化，due 评估把强制请求误报为 `unchanged_since_last_run`（而非 `manual_requested`），且后续语义依赖该字段时无依据。

## 复现
1. 让 DREAM 有一个 active run（长跑或 stub 卡住 `requestDream` 的 promise）。
2. 另开/复用界面点「后台整理记录与恢复 → 现在整理」（`dsha-dream-run-now`，发 `force:true`）。API 返回 `queued:true`。
3. 等 active run 完成：没有新 run；`state.json` 的 pendingRequest 被消费，skipped `unchanged_since_last_run`。
4. 期望：manual force 排队后应真正再跑一轮。

## 修复方案（候选，未选定）
- 方案 A：`DreamPendingRequest` 增 `force?: boolean`，排队时写入；durable 消费时把 force 传给下一次 due 评估。代价：类型+持久化兼容（读旧 state 时 undefined = false 没问题）。
- 方案 B：把「存在 pending manual」直接当 due（无需 force）；但要保留语义：没点「现在整理」的 auto pending 不能绕冷却。方案 A 更直白。

## 修好定义
- 值域：`pendingRequest.force` 为 true / false / undefined（旧 state 缺字段）分别按 force / 非 force / 非 force 处理；BUG-810 的 manual pending bypass 仍让 queued manual 启动，但 queued force 必须让 due 评估 reason 为 `manual_requested`；auto pending 仍须过冷却。
- 表示：`DreamPendingRequest` 增加 `force?: boolean`，schema 校验布尔或 undefined；due 评估的 force 来源 = 当前 opts.force 或 pendingRequest.force。
- 时序：active run 中 `requestDream('manual',{force:true})` → queued 且 pendingRequest 落盘 force=true → active 结束 → follow-up 用 pending force 重评估并真正启动第二轮；pendingRequest 被消费，不会循环重跑。
- 相反证据：`tests/host/dream-growth-host.spec.ts` BUG-810 的 coalesced auto 被丢 / manual 保留测试保持；新增 `timing: a manual force request queued during an active run still runs after the active run (BUG-1103)`（断言 pendingRequest.force 落盘、第二轮启动、journal reason=`manual_requested`）。
- 升维：force 必须随 durable pending request 一起保存与读取，不能只在发起调用的 opts 里短暂存在；否则跨 active run 必然丢失。
- L1重构：扩展 `DreamPendingRequest` 类型与 schema，queue 分支写入 force，due 评估统一读取 `opts.force || pendingRequest.force`。

## 修复关联
- 改动：`src/core/types.ts` 的 `DreamPendingRequest` 增 `force?: boolean`；`src/core/dream/schema.ts` 校验可选布尔；`src/host/dream-coordinator.ts` 排队时落盘 force，due 评估使用 `effectiveForce = opts.force || pendingRequest.force`。
- 红：`pnpm exec tsx checks/test/run.ts tests/host/dream-growth-host.spec.ts` → 新增 BUG-1103 用例失败（`pendingRequest.force` 为 undefined）。
- 绿：同命令 → 20 passed，含 `timing: a manual force request queued during an active run still runs after the active run (BUG-1103)`（断言 force 落盘、第二轮启动、journal `run_started` reason=`manual_requested`）。
- 兄弟面：BUG-810 的 coalesced auto 被丢 / manual 保留测试保持绿；旧 state 无 force 仍通过 schema；force 只在 manual due 分支生效，不绕过 auto 冷却。
