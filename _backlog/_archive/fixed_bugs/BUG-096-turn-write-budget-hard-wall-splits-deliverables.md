---
status: 已修
severity: P1
opened: 2026-11-30
---

# BUG-096：每回合 6 次写盘硬墙 + 专席无提权通道，多文件交付必然被从中间砍断，逼出跨席拼接

> 严重级别：P1（重要）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — 纯核 overflow-allow 正反例 + 宿主 8 次写全落盘用例全绿；审计 overflow-allowed 3 条可查；turn 重置隐性缺陷一并修 ｜ 去向：none

## 症状

一个专席接到「产出 7 份文档」的派单时，只能写出前 5 份：

- 第 6 次写盘触发 `write-budget-ask`；
- 因为子代理审批策略恒为 `never`（见 [BUG-095](BUG-095-auto-rejected-approval-reported-as-pending.md)），该询问被自动拒绝，写盘不落；
- 专席在正文里如实交接「本轮自动写入次数额度为 5 次，已全部用完；后续写入被系统自动拒绝，本会话也不能申请提权」；
- 主理人席只能自己接手补剩下的文件；主理人席同样有 6 次上限，补到一半又撞墙（`Write budget notice: 5/5`），**连自己已知的错误都改不了**。

后果不只是慢：交付物被拆成两个作者、两套口径，出现编号断档与标签错位（[BUG-102](BUG-102-cross-seat-stitched-deliverable-numbering-gaps.md)）。

## 现场证据（2026-11-29，profile `dev`）

「AI 公司收购」专事，专席 `33e5fa45-b370-483b-95af-2b5f9f650490`（cabinet-external）：

- 写盘序列：`00` `01` `02` `03` `04` 成功 → 第 6 个 `05-行动表与待补输入.md` 被拒 → `edit 00-结论摘要…` 被拒。
- 审计：`cabinet/audit/ifc-approvals.jsonl` 09:21:24 / 09:21:30 两行 `denied`。
- 专席交接原文：「本轮自动写入次数额度为 5 次，已全部用完；后续写入（含 `README.md` 与 06/07 两个文件）被系统自动拒绝，本会话也不能申请提权。」

「研发部门改造与工具投资」专事，专席 `d472a2b1-2c74-4455-ba13-f200e13ee194`：

- 审计 09:20:47 第 6 次写（`README.md`）`asked` → 09:20:48 `denied`；该文件最终由主理人席补写。

主理人席（收购专事 `5224ed7b-…`）随后接手写 `06` `07` `README` 并修 5 条断链，途中在会话流里收到两条注入通知：

```
Write budget notice: 4/5 automatic persistent file writes used in this turn.
Write budget notice: 5/5 automatic persistent file writes used in this turn.
```

它倒数第二步已经发现自己把 `README` 的 `05-`／`06-` 标签写错（实际文件是 `06`／`07`），但额度已尽，只能把缺陷写进正文向主人承认。

## 根因（已确认 + 待定）

已确认：

- 预算默认值：`packages/cabinet-core/src/ifc/budget.ts:36-37`（`freeLimit = 3`、`hardLimit = 6`）。
- 第 6 次写触发 `ask-pre`：`budget.ts:80-90`；由 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:419-440` 转成审批询问。
- 计数按 **turn** 归零（`resetTurn`），不按任务/交付物计；一个 turn 里写 7 个文件在语义上就是不可能完成的。
- 专席拿不到提权：子代理 `approval/policy = never`（`vendor/dsh/packages/subagent/subagent/src/child-agent.ts:253`，只读，禁改）。

已拍板（2026-11-30，主人授权 owner 裁决）：选 B。对 `never` 席位（subagent 子会话，判据 `session.header.origin === 'subagent'`）的非敏感写 `ask-pre` 降级为「放行 + 审计 `write-budget-overflow-allowed`」，敏感操作仍由 `checkHardGuardSync` 硬拒（硬护栏是安全边界）。交互式根会话（主理人/直连专席）保持现行为：触顶真实询问，可批准。另修复同文件内发现的隐性缺陷：`ifc-hooks` 的 turn 预算重置只认 `user`/`cabinet-consult` 两种消息源，「派单回传」与 `schedule` 唤醒的 turn 不清零计数，主理人被回传唤醒后继续沿用旧额度——本次一并修。

## 复现

1. `pnpm start` 起 dev 实例。
2. 开一个专事，给专席派单：「产出 8 个 Markdown 文件到 `deliverables/<date>-<slug>/`」。
3. 观察：`deliverables/` 下只有 5 个文件；审计出现 `write-budget-ask … denied`；专席正文出现「额度用尽/不能提权」字样。
4. 再让主理人席补写第 6 个之后的文件，观察它在第 5 次写入后收到 `Write budget notice: 5/5`。

## 修复关联

- `packages/cabinet-core/src/ifc/budget.ts:15-37`（limits 与计数模型）
- `packages/cabinet-core/src/ifc/budget.ts:76-98`（`ask-pre` / `warn-post` 判定）
- `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:419-440`（提交后计数与注入通知）
- `packages/dsh-smart-assistant/src/host/roster-bridge.ts`（派单记录，若要按任务计额度）
- 上游只读约束：`vendor/dsh/packages/subagent/subagent/src/child-agent.ts:253`

## 修好定义

1. 一个专席在单次派单内可完成 ≥8 个文件的交付，不出现「写到一半被拒」。
2. 额度仍对敏感操作（删除、凭据路径、外发、系统路径）保持硬拒，且审计可查。
3. 若仍触顶：专席能拿到明确、可执行的下一步（申请一次性额度或拆单），而不是「不能提权」。
4. 回归测试覆盖：单 turn 8 次写 → 全部落盘；10 次写 → 第 9/10 次按既定策略处理且审计完整。

## 修复记录

已修（同上 commit）：budget 对 never 席位非敏感写触顶降级 overflow-allow + 审计 `write-budget-overflow-allowed`；敏感操作仍由硬护栏 ask-pre；交互席位保持真实询问；`ifc-hooks` turn 预算重置补齐「派单回传」与「schedule」两种唤醒源。回归：单 turn 8 次写全部放行落盘、第 9/10 次继续按降级策略放行并审计。
