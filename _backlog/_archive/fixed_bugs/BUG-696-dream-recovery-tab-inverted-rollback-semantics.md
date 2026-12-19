---
status: 已修
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-696：DreamRecoveryTab「强制回滚到修改前」发送 resolved_reapplied 触发正向重放，且跳过不可信确认

> 严重级别：P1（用户点击回滚反而再次写入被冲突的修改，并绕过外源确认）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S5 回归 core 5 绿 + dream 4 绿 + client 7 绿 · 相关 host/核心 suite 53 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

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

## 修好定义

1. 服务端新增 `resolved_force_reverted`：needs_attention 记录调用后写入 beforeSnapshot 内容（修改前快照），不是正向重放；其它 terminal 不变。
2. DREAM 页面「强制回滚到修改前」发该 resolution；可选外源记忆提案不再默认 `confirmUntrusted:true`，须显式二次确认后才传 true。
3. 回归覆盖：facade 恢复 beforeSnapshot；UI 发新 resolution；外源可选建议二次点击。

## 修复落地（2026-12-20）

- 变更：`src/core/types.ts` 的 MemoryApplyStatus 增 `resolved_force_reverted`（`core/dream/schema.ts` 同步允许）；`src/host/memory-write-facade.ts` 在该 resolution 下读取 `beforeSnapshot` 恢复主记忆、写快照/审计并把 linked proposal/conflict 回退；`dream-routes.ts` 接受该值；`dream-tab.tsx` 按钮改发它，并把可选外源记忆的 `confirmUntrusted` 改为二次点击才 true。
- 回归：`tests/host/dream-coordinator-and-facade.spec.ts` BUG-696（外部漂移 → needs_attention → force revert 得到 before 文本）；`tests/client/dream-tab.spec.ts` 更新 force-revert 提交值 + 外源 optional 首次不请求、二次带 `confirmUntrusted:true`。
