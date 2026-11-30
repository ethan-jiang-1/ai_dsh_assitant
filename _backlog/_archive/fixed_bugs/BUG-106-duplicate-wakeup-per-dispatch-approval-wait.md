---
status: 已修
severity: P2
opened: 2026-11-30
---

# BUG-106：同一派单连续两次等待态各自立即唤醒专事，产生两条重复的「去审批」回复

> 严重级别：P2（次要）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — 同一派单第三次 asked 不再产生新通知（用例断言 followups 计数不增）；队列按 dispatchId 替换 + waitingNoticeSent 抑制 ｜ 去向：none

## 症状

一个专席因为额度/审批连续触发两次询问（`write` 一次、`edit` 一次），专事窗口被**分别立即唤醒**两次，于是主人在专事里看到两条几乎同义、间隔数秒的回复：

- 17:21:31：「麻烦你到左侧栏『调研与情报官』会话（橙点）……点一下批准」
- 17:21:35：「又卡在第二道审批……一路批准到底（推荐）」

两条都在让主人去做同一件事，而这件事（批准）当时已经不可能执行（见 [BUG-095](BUG-095-auto-rejected-approval-reported-as-pending.md)）。多等 4 秒完全没有新增信息。

## 现场证据（2026-11-29，profile `dev`）

「AI 公司收购」专事 `5224ed7b-…`：

| 本地时间 | 事件 |
|---|---|
| 17:21:24 | `approval/asked`（write）→ 专事收到「暂停，等待审批」结算通知 |
| 17:21:24 | `approval/decided`（rejected，同一秒） |
| 17:21:30 | `approval/asked`（edit）→ 专事再收一条「暂停，等待审批」 |
| 17:21:30 | `approval/decided`（rejected，同一秒） |
| 17:21:31 | 专事助手第 1 条回复 |
| 17:21:35 | 专事助手第 2 条回复 |

## 根因（已确认）

- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:477`：`handleAsyncWaitingApproval()` 结尾调用 `this.enqueueSettlement(updated, '', true)`，第三参为“立即发送、跳过合并窗口”。
- 每次 `approval/asked` 都会走一遍（`:244-249`），同派单没有幂等/合并键；`approval/decided` 也不撤销或更新已发出的那条。
- 结算队列的合并逻辑对“等待态”被刻意绕过（注释原文：「Notify caller immediately (bypass coalesce delay) so user sees the pending specialist approval right away」）——初衷是及时，代价是刷屏且信息重复。

## 复现

1. 让一个专席在一个 turn 内连续触发两次需要审批的写（例如额度墙 + 一次 `edit`）。
2. 在专事窗口观察：出现两条独立的助手回复，内容高度重复。
3. 断言（正确行为）：同一派单的等待态合并为一条，后续状态变化就地更新而不是新增一条。

## 修复关联

- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:450-478`（`handleAsyncWaitingApproval` 与立即结算）
- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:244-257`（事件入口与 decided 处理）
- `packages/dsh-smart-assistant/src/host/roster-bridge.ts`（结算队列的合并/去重实现）

## 修好定义

1. 同一 `dispatchId` 的等待态在同一 turn 内最多产生一条用户可见通知；后续 `asked/decided` 只更新该条的状态。
2. 立即通知保留（不退回合并延迟），但以「同派单去重」为前提。
3. 通知内容随 outcome 更新（与 [BUG-095](BUG-095-auto-rejected-approval-reported-as-pending.md) 共用判据）。
4. 回归：连续两次 `asked` → 专事只多一条回复；`decided(rejected)` 后该条文案变为“无需你处理”。

## 修复记录

已修（同上 commit）：enqueueSettlement 按 dispatchId 去重替换、flush 后 waitingNoticeSent 抑制同派单后续等待通知、时间线同标签去重；被拒后已在队的等待通知被 retarget 为「审批已有结果」。回归：`BUG-099/106` spec 断言 3 次 asked 仅 1 条等待通知。
