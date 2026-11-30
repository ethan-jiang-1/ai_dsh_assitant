---
status: 已修
severity: P0
opened: 2026-11-30
---

# BUG-095：专席审批在 25–59ms 内被自动拒绝，派单层仍广播「等待主人审批/确认」，把主人指向一个不存在的批准按钮

> 严重级别：P0（阻断）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — subagent 派单 asked 不升级等待态、不广播去批准（新事件流 spec 断言）；decided 按 outcome 分流（纯核+宿主用例）；金样 diff 过目；eval replay 全绿 ｜ 去向：none

## 症状

专席子会话里发生一次需要审批的写操作时：

1. 子会话写入 `approval/asked`；
2. 几十毫秒内写入 `approval/decided {outcome: "rejected"}`（实测 3 次：**25ms / 32ms / 59ms**，由子会话日志 `approval/asked.time` 与 `approval/decided.time` 相减得出）——因为子代理的审批策略恒为 `never`，没有人有机会点任何东西；
3. 但派单层（`CabinetRosterService`）在收到 `approval/asked` 的那一瞬把派单置 `waiting_approval`，向专事窗口注入「暂停，正在等待主人审批/确认（approval_asked:write）」，并建议主人去专席会话「点批准」；
4. 主人去了，会话里**没有任何审批条**；回来问「你怎么反问我呢？我怎么才能看到」。

这是本次用户抱怨链（2026-11-30 20:05 三条追问 + 20:05:59 客厅抱怨）的直接上游：用户被告知有一个待办，那个待办不存在。

## 现场证据（2026-11-29，profile `dev`，`DSH_HOME=<repo>/runtime/harness-home`）

审批审计 `cabinet/audit/ifc-approvals.jsonl`（UTC，+8 即本地）：

```
09:20:47  write-budget-ask  research  write  → asked
09:20:48  write-budget-ask  research  write  → denied     ← 1 秒后自动拒绝
09:21:24  write-budget-ask  research  write  → asked
09:21:24  write-budget-ask  research  write  → denied     ← 同一秒
09:21:30  write-budget-ask  research  edit   → asked
09:21:30  write-budget-ask  research  edit   → denied     ← 同一秒
```

对应的专席子会话日志（`sessions/<workspace>/33e5fa45-…/session.v4.jsonl.zstd` 与 `d472a2b1-…/`）：

```
approval/policy        {"policy":"never","source":"delegation"}
approval/asked         {"toolName":"write","reason":"Per-turn persistent write budget reached (6 >= 6) …"}
approval/decided       {"outcome":"rejected"}
```

同一时刻专事窗口对主人说的话（会话 transcript）：

- 17:20:53 研发专事：「调研与情报官卡在一个写文件审批上，需要你点一下确认才能落盘。请到侧栏『调研与情报官』会话（橙色圆点或幕僚室）点通过审批」
- 17:21:31 收购专事：「麻烦你到左侧栏『调研与情报官』会话（橙点）…点一下**批准**」
- 17:21:35 收购专事：「又卡在第二道审批…**一路批准到底（推荐）**」

第 3 条建议在物理上不可能执行：`never` 策略下没有“批准”这个状态。

## 根因（已确认部分 + 待确认部分）

已确认：

- 上游 DSH 在委派时把子代理审批策略硬置为 `never`：`vendor/dsh/packages/subagent/subagent/src/child-agent.ts:250-254`（`approvalPolicy: parent.ctx.get('approval') === undefined ? undefined : 'never'`）。
- 本仓在收到任意 `approval/asked` 就升级为等待态并立即通知：
  `packages/dsh-smart-assistant/src/host/roster-bridge.ts:244-249` → `handleAsyncWaitingApproval()`（`:450-478`）→ `enqueueSettlement(..., true)`。
- 收到 `approval/decided` 时只做两件事：从 pending 集合删除、静默 resume（`:252-255` → `maybeResumeRunningAfterInteraction` `:480-497`），**完全不读 `outcome`**；且 resume 步骤文案写死为「审批通过，继续执行」（`:491`）。

已拍板（2026-11-30，主人授权 owner 裁决）：选 (a)——子代理不发起审批。预算层对 `never` 席位把 `ask-pre` 降级为「放行 + 审计 `write-budget-overflow-allowed`」（与 [BUG-096](BUG-096-turn-write-budget-hard-wall-splits-deliverables.md) 方案 B 同一次裁决）；派单层对 subagent 派单的 `approval/asked` 不再升级 `waiting_approval`、不广播「去批准」，`decided` 按 outcome 分流文案。残余的 ask（如 WriteApprover 对授权目录外写入的询问）仍会自动拒绝，派单层按本卡判据处理。

## 复现

1. `pnpm start`（dev 实例，preflight 绿）。
2. 在客厅开一个专事，派给任一专席一个「产出 ≥6 个文件」的任务（或任何会触发 `write-budget-ask` 的任务）。
3. 盯三处：
   - `cabinet/audit/ifc-approvals.jsonl`：`asked` 的下一行是否同一秒 `denied`；
   - 专事窗口：是否出现「等待主人审批/确认」；
   - 专席子会话：是否**没有**任何可点击的审批条。
4. 预期（正确行为）：要么真有一条待审批能点，要么根本不该告诉主人“在等你批准”。

最小化复现（不依赖 UI）：把 `TurnWriteBudget` 的 `hardLimit` 临时设为 1，让任一派单专席写第 2 个文件，观察审计两行的时间差。

## 修复关联

- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:244-249`（`approval/asked` 升级）
- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:252-255`、`:480-497`（`approval/decided` 不读 outcome；`:491` 文案写死）
- `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:419-440`（预算 `ask-pre` 的注入点）
- `packages/cabinet-core/src/ifc/budget.ts:80-90`（`ask-pre` 判定）
- 上游只读约束：`vendor/dsh/packages/subagent/subagent/src/child-agent.ts:253`（禁改，只能绕行）
- 同类历史卡：[BUG-081](../_archive/fixed_bugs/BUG-081-lite-ifc-audit-missing-decision-outcome.md) 曾修「审计缺裁决记录」，本次是「裁决没被消费」

## 修好定义

1. `approval/decided {outcome:'rejected'}` 同 tick 到达时：撤销 `waiting_approval`，**不**向专事注入“去批准”，改为一句「该席位无审批权限，已按拒绝继续」。
2. 对 `approval/policy === 'never'` 的会话，任何 `ask-pre` 都不得产生面向用户的“等待审批”承诺；要么降级放行并审计，要么直接按拒绝继续。
3. 派单时间线与文案按 outcome 分流（与 [BUG-099](BUG-099-dispatch-timeline-says-approved-on-rejection.md) 共用判据）。
4. 单测：构造 `asked`→`decided(rejected)` 同 tick 事件流，断言 matter 状态从不变 `waiting_approval`、且结算通知文案不含“批准/确认”。
5. 实机复现步骤 3 的三处观察点全部符合预期。

## 修复记录

已修（commit `fix(host)` 审批语义与写盘预算降级）：roster-bridge 对 executionMode=subagent 的 approval/asked 不再升级 waiting_approval，decided 消费 outcome，时间线与结算文案按 通过/被拒/已答复 分流；wait:true 同步路径不再指向不存在的批准按钮。回归：`BUG-095/096/105` 宿主 spec（asked→decided 同 tick 全链断言）全绿。
