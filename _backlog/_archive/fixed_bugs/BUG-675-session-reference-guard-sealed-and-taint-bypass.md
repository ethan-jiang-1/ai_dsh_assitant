---
status: 已修
severity: P0
opened: 2026-12-19
source: audit
---

# BUG-675：@session 引用守卫放行直属 cabinet-sealed 子代理、丢失 confidentialRead 污点且冷会话 fail-open

> 严重级别：P0（跨会话隔离与机密污点传播链断裂）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S3 回归 5/5 绿 · 相关 host suite 56/57→修复 principalInitiated 回归后 57/57 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

读码审计：对照 `docs/contracts/security.md` 与 `ifc-hooks.ts` 的 `@session` 引用守卫实现，静态确认 `isDirectChild` 早退、缺 `markConfidential` 传播与冷会话 fail-open 三处缺口。

## 现象与现场证据
- 读码检查 [ifc-hooks.ts](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L936-L1015)：
- - L962 `if (isDirectChild) return true` 在 L967 `if (targetInfo.sealed) return false` 之前直接放行，父会话可直接 `@reference` 直属 `cabinet-sealed` 专席子代理会话；
- - L1006–1010 `guardedPrepare` 仅在 `targetSeat?.preset === "cabinet-external" || targetTaint.untrustedInput` 时调用 `host.taint.markUntrusted(...)`，未在引用涉密会话时调用 `host.taint.markConfidential(...)`；
- - L945–955 `isTargetSealedOrConfidential` 对已轮换进 `retiredSessionIds` 或冷存储（不在 `ctx.agents` 活跃且不等于 `seat.currentSessionId`）的 `cabinet-sealed` 会话得到 `targetPreset = undefined` 与 `targetSeat = undefined`，返回 `{ sealed: false, confidential: false }`（fail-open）。

## 根因（读码确认）
- 直接子会话快捷放行置于 `sealed` 隔离判定之前；引用后污点传播缺失 `confidential` 分支；目标会话归属未覆盖 `retiredSessionIds` 与持久化会话头且未知态未 fail-closed。

## 复现
1. 主席（`cabinet-general`）派发 `cabinet-sealed` 子代理后，在主席会话调用 `sessionReferenceResolver.prepare` 引用该子代理 `sessionId`。
2. 轮换 `cabinet-sealed` 席位使其旧会话进入 `retiredSessionIds`，再从 `cabinet-general` 引用旧会话 ID。
3. 引用持有机密污点的 `cabinet-general` 会话后检查调用方 `host.taint.effective()` 中 `confidentialRead` 仍为 `false`。

## 修复方案（候选，未选定）
- 方案 A：移除 `isDirectChild` 对 `cabinet-sealed` 的豁免，将无法确定预设/密级的冷会话一律按 fail-closed 拒绝（同时查 `retiredSessionIds` 归属），并在 `guardedPrepare` 补齐 `confidentialRead` 传播（代价：引用历史非密会话需先查会话头确认预设）。
- 方案 B：仅允许 `@session` 引用已确认活跃且非 `cabinet-sealed` 的同级非涉密会话（代价：收窄跨会话引用范围）。

## 修好定义

1. @session 引用：目标为 cabinet-sealed（含直属子会话）一律拒绝，不能经 isDirectChild 捷径放行。
2. 无法解析 target seat/agents 元数据的冷/轮换会话 fail-closed 拒绝；轮换后 retiredSessionIds 里的目标能解析到原 seat。
3. prepare 放行并引用 confidential 目标后，调用方 taint.confidentialRead 置位。
4. 回归测试覆盖 sealed child 被拒、retired 被拒与 confidential 引用后污点。

## 修复落地（2026-12-20）

- 变更：`src/host/ifc-hooks.ts` `resolveTargetSeat` 纳入 `retiredSessionIds`；`isSessionReferenceAllowed` 对无法解析 seat/agent 的目标 fail-closed，并把 sealed 判定提到 direct-child 之前；`guardedPrepare` 对 confidential 目标调用 `host.taint.markConfidential(callerSid, ...)`。
- 回归：`tests/host/round1-s3-taint.spec.ts` BUG-675：chief 看不到 sealed child / retired sealed / 无法 readonly 目标，`prepare` 拒绝 sealed child，并对 confidential 引用置 confidentialRead；BUG-477 原测试仍过。
