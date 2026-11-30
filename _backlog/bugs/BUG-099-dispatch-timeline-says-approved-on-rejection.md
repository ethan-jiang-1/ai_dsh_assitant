---
status: 修复就绪
severity: P1
opened: 2026-11-30
---

# BUG-099：派单时间线把「审批被拒」写成「审批通过，继续执行」

> 严重级别：P1（重要）｜发现：2026-11-30｜状态：修复就绪 ｜ 审查：—（出口前填）｜ 去向：—（出口前填）

## 症状

派单详情/幕僚室里，一次被自动拒绝的审批，时间线读起来是「通过」：

```
派生隔离专席子代理 → 机要秘书 隔离执行中 → 等待人工审批确认 → 审批通过，继续执行 → 复核完成并回流专事会话
```

而审计里同一时刻是 `denied`。这条文案同时污染三处：派单时间线、matter 状态推导、以及主人对「到底批没批」的判断。

## 现场证据（2026-11-29，profile `dev`）

`cabinet/dispatches.json` 三条件记录，最后三步均为：

```
"等待人工审批确认" | "审批通过，继续执行" | "复核完成并回流专事会话"
```

同时间的 `cabinet/audit/ifc-approvals.jsonl`：

```
09:20:47 write → asked ;  09:20:48 write → denied
09:21:24 write → asked ;  09:21:24 write → denied
09:21:30 edit  → asked ;  09:21:30 edit  → denied
```

主人侧看到的相关对话：

- 17:20:53 专事：「调研与情报官卡在一个写文件审批上，需要你点一下确认才能落盘。」
- 17:21:35 专事：「又卡在第二道审批……一路批准到底（推荐）。」

## 根因（已确认）

`packages/dsh-smart-assistant/src/host/roster-bridge.ts:480-497` 的 `maybeResumeRunningAfterInteraction()`：

- 只要该会话的 `pendingInteractions` 为空，就把 `waiting_approval` 无条件翻回 `running`；
- 追加步骤用的是**硬编码文案** `appendDispatchStep(existing, '审批通过，继续执行', 'running', nowIso())`（`:491`）；
- 上游 `approval/decided` 事件里明明带着 `outcome: "rejected" | "approved"`，这里完全没有消费（事件入口见 `:252-255`）。

## 复现

1. 让一个专席触发 `write-budget-ask`（额度见 [BUG-096](BUG-096-turn-write-budget-hard-wall-splits-deliverables.md)）。
2. 查 `cabinet/audit/ifc-approvals.jsonl`：应看到 `denied`。
3. 同时查 `cabinet/dispatches.json`（或 UI 的派单时间线）：最后几步一定含「审批通过，继续执行」。
4. 两者对不上即为复现。

## 修复关联

- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:252-255`（`approval/decided` 入口未读 outcome）
- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:480-497`（resume 与硬编码步骤文案）
- `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:95-125`（审计侧已能拿到 outcome，可复用）
- 上游事件形状：`vendor/dsh/packages/interaction/user-approval/src/index.ts`（`approval/decided` 的 `outcome` 字段）

## 修好定义

1. `approval/decided` 的 outcome 传入 resume 路径，步骤文案按结果分流：`审批通过，继续执行` / `审批被拒，按拒绝继续`。
2. `waiting_approval` 只能在「确实存在待人工裁决项」时出现（与 [BUG-095](BUG-095-auto-rejected-approval-reported-as-pending.md) 共用判据）。
3. 派单时间线与审计流水对同一 dispatch 的结果一致，可机械比对。
4. 单测：`asked` + `decided(rejected)` → 断言时间线不含「通过」字样。
