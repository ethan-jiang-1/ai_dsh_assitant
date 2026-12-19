---
status: 排查中
severity: P0
opened: 2026-12-19
source: audit
---

# BUG-680：remember_preference 与 revise_memory 忽略 taint.confidentialRead 并向 cabinet-external 广播 delta

> 严重级别：P0（机密数据可经共享记忆无审批写入并自动推送至外联档）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

读码审计：对照 `docs/contracts/security.md` 的 Lite-IFC 与 `brain-hooks.ts` 的 `remember_preference` / `revise_memory`，静态确认只判 `untrustedInput` 而忽略 `confidentialRead`，并经 `service.ts` 的 `consumeMemoryDeltaForSession` 广播至全席位。

## 现象与现场证据
- 读码检查 [brain-hooks.ts](../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L323-L430) 与 [brain-hooks.ts](../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L536-L605)：`remember_preference` 与 `revise_memory` 均仅判断 `taint.untrustedInput`，完全未检查 `taint.confidentialRead`。
- 读码检查 [service.ts](../../packages/dsh-smart-assistant/src/host/service.ts#L1407-L1460)：写入 `USER.md` / `shared/MEMORY.md` 后调用 `host.recordMemoryChange(...)`（未传 `seatId`），`consumeMemoryDeltaForSession` 会将无 `seatId` 的增量推送给包含 `cabinet-external` 在内的全部活跃会话。

## 根因（读码确认）
- 共享记忆写入工具与增量广播通道仅防 `untrustedInput` 投毒，遗漏了 Lite-IFC 另一维度的 `confidentialRead` 防泄漏约束。

## 复现
1. 在主席会话中先读取机密文件使 `taint.confidentialRead === true`（保持 `untrustedInput === false`）。
2. 调用 `remember_preference` 或 `revise_memory` 将含机密内容的条文写入 `shared/MEMORY.md`。
3. 观察直接返回 `status: "applied"`，且 `cabinet-external` 会话下轮 `agent/pre-step` 自动收到该 delta 摘要。

## 修复方案（候选，未选定）
- 方案 A：当 `taint.confidentialRead === true` 时，`remember_preference` 强制降级为 `pending_confirmation`（标 `confidentialContext: true`），`revise_memory` 拒绝自动修改，落盘确认前绝不广播 delta（代价：涉密对话里记偏好需主人点一次确认）。
- 方案 B：将涉密会话的 `remember_preference` 隔离到主席私有记忆，并禁止向 `cabinet-external` 广播无 `seatId` 的 `shared/MEMORY.md`/`USER.md` 增量（代价：减弱外联席对主人最新偏好的实时同步）。
