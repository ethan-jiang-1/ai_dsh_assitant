---
status: 已修
severity: P1
opened: 2026-11-30
---

# BUG-098：专事 `done` 的语义是「这一轮跑完了」，却被渲染成「已交付」

> 严重级别：P1（重要）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — 纯对话 turn 落 turned、无交付目录不显示已交付（宿主生命周期用例）；旧 done 读时迁移 delivered（纯核用例）；V5-S2 改真实目录后 delivered 断言全绿 ｜ 去向：none

## 症状

专事里只要发生一次用户→助手轮次，无论助手是给了成品、还是只回了一句「这个画面没有推送通道」、还是反问主人，专事状态都会变成 `done`，卡片/侧栏/悬浮卡统一显示「✓ 已交付」或「✓ 已回流」。

于是出现三种错误陈述：

1. **没交付也显示已交付**：收购专事在 17:21:52 的交付其实缺 `06`/`07`/`README` 三份，卡片仍带 `done`。
2. **反问也显示已交付**：20:05 三个专事的回复都是机制解释或反问，全部 `done`。
3. **交付后又被新一轮对话改写成 `done`**：`summary` 也跟着被覆盖（见 [BUG-103](BUG-103-matter-summary-first-line-fragment.md)）。

## 现场证据（2026-11-29 / 11-30，profile `dev`）

`cabinet/shared/matters.json` 当时三条记录：

```json
{ "title": "AI 公司收购",     "status": "done", "updatedAt": "2026-11-30T12:05:37.811Z" }
{ "title": "太太的 BBQ Party", "status": "done", "updatedAt": "2026-11-30T12:04:40.267Z" }
{ "title": "研发部门改造与工具投资", "status": "done", "updatedAt": "2026-11-30T12:05:13.294Z" }
```

其中「AI 公司收购」在 2026-11-29 17:21:52 交付时只有 5 份文件（专席自述 `06/07`/`README` 未写入），`done` 在那一刻就已经成立。

时间线（本地）：

- 17:21:52 专席回传「5 份文件，还有 2 项未写入」→ matter `done`
- 17:22:31–17:23:04 主理人席补写 `06`/`07`/`README`、修 5 条断链
- 20:05:37 主人问「能通知我吗」→ 新一轮 turn 结束 → matter 再次 `done`，`summary` 被改成「不会。这个画面没有‘推送通道’……」

## 根因（已确认）

- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:430-448`：`handleMatterTurnEnd()` 在每个 `turn/end` 执行
  `commitMatter({ status: computeMatterStatus(matterId, 'done'), summary: summarizeMatterText(reply) })`。
- `computeMatterStatus()`（`:397-402`）只看派单：有 `waiting_approval` → `waiting_approval`；有 `queued/running` → `active`；否则返回传入的 fallback（此处恒为 `'done'`）。
- 因此 `done` 的实际含义 =「没有派单在跑」，与「交付完成并验收」无关。

## 复现

1. 开一个专事，什么都不派，直接在专事里说「你好」，等助手回完。
2. 查 `cabinet/shared/matters.json`：该 matter `status` 变为 `done`。
3. 看客厅卡片/侧栏：显示「已交付 / Ready」。
4. 断言（正确行为）：从未产出交付物的专事不可能是「已交付」，应为「对话中」或「无交付」。

## 修复关联

- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:397-402`（状态推导）
- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:430-448`（turn end 写 `done`）
- `packages/dsh-smart-assistant/src/client/chrome/cards.ts:10-16`（`matterStatusInfo` 文案）
- `packages/dsh-smart-assistant/src/client/matter-cards.ts:62-71`（卡片 `data-status`）
- `packages/dsh-smart-assistant/src/client/sidebar-slots.ts:55-59`（侧栏状态文案）

## 修好定义

1. 状态集合区分 `active`（有派单在跑）/ `waiting_approval` / `turned`（有人在对话）/ `delivered`（有交付物且通过校验）/ `archived`。
2. `delivered` 仅当「派单 `done` + `deliverableDirs` 非空 + 交付物校验通过」三者同时成立。
3. 一轮普通对话结束时状态为 `turned`，UI 文案不得出现「已交付」。
4. 与 [BUG-097](BUG-097-lobby-no-unread-signal-for-matter-replies.md) 共用状态模型，回归测试覆盖上述三种场景。

## 修复记录

已修（同上 commit）：MatterStatus 扩为 active/waiting_approval/turned/delivered/archived；delivered 门槛=派单 done+交付目录非空（dirHasFiles 轻校验）；每个 turn/end 不再无条件 done。卡片/悬浮/hero/dock 全渲染面随新状态分流。
