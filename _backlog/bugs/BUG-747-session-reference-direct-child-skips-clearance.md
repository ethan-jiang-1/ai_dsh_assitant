---
status: 排查中
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-747：@session 引用：直系子会话在保密级别检查之前直接放行，internal 席可读 confidential 子席原文

> 严重级别：P1（`isSessionReferenceAllowed` 的 `if (isDirectChild) return true` 位于 `seat.clearance !== confidential && targetInfo.confidential` 之前；低密级调用者只要拿到直系子会话 id 就跳过密级门）｜发现：2026-12-21（Round-3 对抗审计）｜状态：排查中

## 抓法

读码审计：逐行读 `host/ifc-hooks.ts:965-987` 的 `isSessionReferenceAllowed` 判定顺序，对照 `docs/contracts/security.md` 的密级门与 `resolveTargetSeat` 的 target clearance 解析。无 tracked 修改；本轮未写 host 级实跑复现（见「复现」的最小配置）。

## 现象与现场证据

- 读码 `host/ifc-hooks.ts:965-987`：
  ```
  971  const targetInfo = isTargetSealedOrConfidential(targetSid)
  972  if (targetInfo.sealed) return false
  ...
  981  if (isDirectChild) return true
  ...
  985  if (seat.clearance !== 'confidential' && targetInfo.confidential) return false
  ```
  `isDirectChild` 为 `targetAgent.session.header.parentSession === callerSid`（或 `rootSessionIdOf(targetSid) === callerSid`）。
- 也就是说：sealed 有专门先判，但 confidential（非 sealed）的密级门在直系子会话快捷路径之后；只要 `isDirectChild` 成立就 `return true`，`seat.clearance !== 'confidential' && targetInfo.confidential` 永远走不到。
- 可达配置：自定义一个 `preset: cabinet-general` + `clearance: internal` 的席位，`canDispatch: true`，`canConsult` 含一个 `clearance: confidential` 的 general 席；通过 `cabinet_ask` 生成的直系子席（`parentSession === callerSid`）后用 @session 引用它。默认蓝图 4 席的 general 席都是 confidential，所以默认包里不直接暴露。

## 根因（读码确认）

- 判定顺序把「父子关系」当成了无条件通行证，而密级门（`targetInfo.confidential`）被写在后面；同一函数对非直系目标会做 `seat.clearance !== 'confidential' && targetInfo.confidential → false` 的检查，说明该门是合同要求，只是被短路。
- 涉及 `docs/contracts/security.md:13` 的密级/污点门与 `docs/contracts/data-model.md` 的 clearance 字段语义。

## 复现

1. 配置：`seatA = {preset:'cabinet-general', clearance:'internal', canDispatch:true, canConsult:['seatB']}`，`seatB = {preset:'cabinet-general', clearance:'confidential', …}`。
2. 以 seatA 会话发起 `cabinet_ask(to: 'seatB', wait:false)`，得到直系子会话 `childSid`（`header.parentSession === seatA 会话 id`）。
3. 在 seatA 会话里用 `@session` 引用 `childSid` → `isSessionReferenceAllowed` 走 `isDirectChild` 直接 `true`（应被 `seat.clearance !== confidential && targetInfo.confidential` 拒）。
4. 读码对照即可确认：把 981 的 `return true` 临时改成走到 985 的分支，低密级调用会被拒。

## 修复方案（候选，未选定）

- 方案 A：把 `seat.clearance !== 'confidential' && targetInfo.confidential` 的检查提到 `isDirectChild` 之前（所有 caller 一律过密级门），再允许直系子会话免其它角色限制（代价：极小）。
- 方案 B：直系子会话只在「子席 clearance ≤ 调用者 clearance」时放行（代价：要解析双方 clearance，处理未定义值）。
- 方案 C：直系子会话也走 `evaluateCrossSeatTransfer` 的同等审批/门控（代价：可能改变正常父子引用体验）。
