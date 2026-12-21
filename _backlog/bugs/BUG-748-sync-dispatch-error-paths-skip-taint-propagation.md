---
status: 排查中
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-748：同步专席派单的错误收尾跳过污点传导：confidentialRead/untrustedInput 未置位即结束

> 严重级别：P1（`propagateDispatchResultTaint` 只在完成路径调用；`waitForSessionTurn` 的 turn/end 非 completed 错误分支与 `startActivation` 的 errReason 分支直接 finish(error) 就 return）｜发现：2026-12-21（Round-3 对抗审计）｜状态：排查中

## 抓法

读码审计：对比 `host/dispatch-coordinator.ts` 中所有 `propagateDispatchResultTaint` 调用点与同步派单（wait:true）的 error 分支（`waitForSessionTurn` 的 turn/end 非 completed 分支、subagent `activation.result` 的 errReason 分支）；异步 settle 路径（:568）始终传导。

## 现象与现场证据

- 调用点（grep）：`:568`（settleAsyncDispatch，异步一律）、`:1192`（sync subagent 成功路径）、`:1622`（waitForSessionTurn completed 路径）。
- 读码 `host/dispatch-coordinator.ts:1179-1187`：`if (errReason !== undefined) { finish({status:'error',…}); return }`，前面没有 `propagateDispatchResultTaint(...)`；`:1603-1620` 的 `turn/end` 非 completed 分支同样直接 `finish({status:'error',…})` 就 return。
- 同函数成功分支在 finish 前先 `this.propagateDispatchResultTaint(sid, targetSeat, dispatchId, childSid)`（:1192）与 `:1622`；`propagateDispatchResultTaint`（:583-597）按 `targetSeat.preset === 'cabinet-sealed' || targetTaint.confidentialRead` 标 confidential、`cabinet-external || targetTaint.untrustedInput` 标 untrusted。
- 影响面：`wait:true` 的同步派单里，confidential/sealed/external 专席执行到一半报错（stopReason 非 completed / turn/end reason 非 completed）时，调用会话不置污点；之后可继续做需要 clean origin 的外联/引用动作。

## 根因（读码确认）

- `docs/contracts/security.md:14`：一旦读取机密资料 / 接收专席回传，`confidentialRead` 即刻动态置位，后续向 cabinet-external 发简报 100% 触发审批；`:15`：接收 external 结果或已染 untrustedInput 专席回传同步置位 untrustedInput 并包裹。
- 失败/中断回传同样是「回传」；这里把「成功才传导」写成了隐式前提。

## 复现

1. 读 `host/dispatch-coordinator.ts` 的 `:1179-1187` 与 `:1603-1620`，确认两个 error 分支都没有 `propagateDispatchResultTaint` 调用。
2. 现有 `tests/host` 里 `propagateDispatchResultTaint` 的覆盖只在 completed 路径；加一条「wait:true + 子席 stopReason=error/aborted」的 host 测试即可见红（见修复候选的验收思路）。
3. 对照：把同一场景的 `wait:false` 走 `settleAsyncDispatch`，会传导。

## 修复方案（候选，未选定）

- 方案 A：在 `finish({status:'error'})` 之前无条件调用 `propagateDispatchResultTaint`（与成功分支同一行代码，代价：小）。
- 方案 B：把 taint 传导移到 `finish`/`settle` 的公共收口（所有终态都经过），避免再漏分支（代价：要理清 finish 的调用面）。
- 方案 C：在 `cleanupDispatchTracking` 里统一做（代价：语义混入清理函数）。
