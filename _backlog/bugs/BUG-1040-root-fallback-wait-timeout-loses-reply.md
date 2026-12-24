---
status: 排查中
severity: P1
opened: 2026-12-25
source: audit
classes: [M9, M8]
---

# BUG-1040：root-session fallback 的 `wait:true` 同步派单超时/中止后把派单标成终态并清 active——专席仍在跑的回合结束后结果永久丢失

> 严重级别：P1（`cabinet_ask(wait:true)` 90s 超时或调用方中止时，root-session fallback 分支已把派单写成 error/interrupted 并清掉 active；专席真正完成时无唤醒、无回复，`replyPreview` 永远 undefined；默认 subagent 路径同场景保留 running 并稍后 settle）｜发现：2026-12-25（Round-8 对抗审计 · r8-host-runtime）｜状态：排查中

## 抓法
rootFallback 环境 `cabinet_ask(wait:true)` → 让专席 `turn/start` → 等 90s 超时（探针把 90000 缩成 30ms）→ 再发 assistant/message + turn/end 看是否回传。

## 现象与现场证据
```
active dispatch = dsp-... running
tool outcome after timeout = {"status":"awaiting_principal_in_advisor_session",...,"reason":"wait_timeout_90s",...}
dispatch after timeout = error wait_timeout_90s
dispatch after advisor turn/end = error | replyPreview = undefined
primary followups after timeout = 0
```

同一分支的 caller_aborted 变体（`probe-sync-abort-lost-reply.ts`）：

```
dispatch after abort = interrupted caller_aborted
dispatch after advisor turn/end = interrupted undefined
primary followups after abort = 0
```

## 根因（读码确认）
`host/dispatch-coordinator.ts:1498-1528`（root-session 同步分支的 `else`）先 `cleanupDispatchTracking(dispatchId, targetSid)` 删除 active 映射，再把记录改成 error/interrupted。随后专席 turn/end 的 `handleAsyncTurnEnd` 取不到 active → 不 settle；`waitForSessionTurn`（:1620-1640）的 session/event 监听已在 `finish` 的 `onExtraCleanup` 里移除。对照 subagent 同步路径：只 `asyncDispatchIds.add`，保持 status=running，等 `activation.result` 到了再 `settleAsyncDispatch`。

## 复现
1. `ctx.subagents.startActivation = undefined`；`ensureSeatSession(ext)`；primary `cabinet_ask({wait:true, to:ext})`。
2. 投递专席 `user/message`(cabinet-consult) + `turn/start`（或等待 `wait_timeout_90s`）。
3. 工具以 `awaiting_principal_in_advisor_session` + `wait_timeout_90s` 返回 → 记录变 error；或 abort 信号 → interrupted。
4. 投递专席 `assistant/message` + `turn/end` → `getDispatches()` 仍 error/interrupted，`replyPreview` undefined，primary 无 followup。

## 修复方案（候选，未选定）
- 方案 A（推荐）：与 subagent 路径对齐——timeout/abort 时不 cleanup、不标终态，只 `asyncDispatchIds.add(dispatchId)` 并保留 `activeDispatchBySession`；让随后的 `turn/end` → `handleAsyncTurnEnd` → `settleAsyncDispatch` 自然收尾。代价：小；需确保 `waitForSessionTurn` 的监听移除后 active 映射还在。
- 方案 B：在 `cleanupDispatchTracking` 之后重新为这些 awaiting 结局挂一个只等该 dispatchId 的 `session/event` 监听（或 `onConsultMessage` 允许 interrupted→running 的受控回退）。代价：中；会触碰 BUG-990 的终态护栏。
- 方案 C：把 timeout 直接当「仍在跑」返回（不标记），并在 dispatch 记录里加 `timedOut:true` 字段供 UI 显示。代价：新增字段。
