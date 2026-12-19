---
status: 排查中
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-696：DreamRecoveryTab「强制回滚到修改前」发送 resolved_reapplied 触发正向重放，且跳过不可信确认

> 严重级别：P1（用户点击回滚反而再次写入被冲突的修改，并绕过外源确认）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

读码审计：对照 `docs/contracts/product.md` 的 DREAM 恢复/确认交互与 `dream-tab.tsx`、`memory-write-facade.ts`，静态确认按钮文案与 `resolved_reapplied` 的 `replayLinePatchForward` 语义相反，且 `confirmUntrusted: true` 被硬编码。

## 现象与现场证据
- 读码检查 [dream-tab.tsx](../../packages/dsh-smart-assistant/src/client/panels/dream-tab.tsx#L296-L303)：按钮文案为「强制回滚到修改前 / Force revert to pre-edit」，吐司为「已回滚到修改前内容」，但提交 `resolution: "resolved_reapplied"`。
- 读码检查 [memory-write-facade.ts](../../packages/dsh-smart-assistant/src/host/memory-write-facade.ts#L109) 与 [memory-write-facade.ts](../../packages/dsh-smart-assistant/src/host/memory-write-facade.ts#L710-L736)：`resolveNeedsAttentionLocked` 对 `resolved_reapplied` 执行 `replayLinePatchForward`（正向重放本次写入，与按钮文案完全相反）。
- 读码检查 [dream-tab.tsx](../../packages/dsh-smart-assistant/src/client/panels/dream-tab.tsx#L417)：采纳可选建议硬编码 `store.resolveMemoryProposal(p.id, "confirm", true)`，强制传 `confirmUntrusted = true`。

## 根因（读码确认）
- 前后端对 `resolved_reapplied` 的语义定义相反；可选建议采纳按钮硬编码了 `confirmUntrusted: true` 跳过风险确认。

## 复现
1. 构造进入 `needs_attention` 状态的 DREAM 写入记录并打开后台整理记录与恢复页。
2. 点击「强制回滚到修改前」，检查目标文件被正向重放了该补丁而非恢复 `beforeSnapshot`。

## 修复方案（候选，未选定）
- 方案 A：服务端新增 `resolved_force_revert`（恢复 `beforeSnapshot` 或强制逆向撤回），前端按钮对齐之，并仅在 `untrustedContext === true` 时弹出显式风险确认而非硬编码 `true`（代价：需更新前后端枚举与恢复测试）。
- 方案 B：保留 `resolved_reapplied` 为正向重放并修改按钮文案为「强制重新应用本次整理」，另增第三按钮「恢复旧快照」（代价：界面选项增多）。
