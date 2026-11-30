---
status: 已修
severity: P1
opened: 2026-11-30
---

# BUG-097：客厅对专事的「有新回复 / 在等你回答」零感知——没有未读状态，也没有待答复信号

> 严重级别：P1（重要）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — 生命周期 spec + routes seen 正反例 + 客户端未读分支用例全绿；点开即清零经 dock 用例断言 ｜ 去向：none

## 症状

主人在三个专事里各问了一句，三个专席都在 8–10 秒内回了（20:04:32→20:04:40、20:05:03→20:05:13、20:05:27→20:05:37），其中两个的回复以「要不要我下一步做…」「需要你拍板…」结尾。回到客厅（私人主理人）后：

- 侧栏三个专事行没有任何未读标记；
- 专事卡仍写「✓ 已交付」；
- 输入框上方没有任何「某某在等你回答」；
- 主人只能逐个点进专事才发现有回复。

用户原话（2026-11-30 20:05:59，客厅）：
> 显而易见，3个对话子对话都有疑问要问我，但是我在这个界面上什么都看不到，只能进入对话才能看到，这个用户体验实在太糟糕了

## 现场证据（2026-11-30，profile `dev`）

| 本地时间 | 会话 | 内容 |
|---|---|---|
| 20:04:32 | 太太的 BBQ Party `489c3953-…` | 用户：「能继续跟你对话来调整这个方案吗 然后你再把它放到独立的对话里吗」 |
| 20:04:40 | 同上 | 助手回复以问题收尾（提供多个调整轴，等主人选） |
| 20:05:03 | 研发部门改造与工具投资 `336621e0-…` | 用户：「哎，我反问你，你这里头如果有问题的话，你怎么反问我呢？我在私人主理人那边怎么能看到呢」 |
| 20:05:13 | 同上 | 助手回复（机制解释） |
| 20:05:27 | AI 公司收购 `5224ed7b-…` | 用户：「我如果不换到这个对话里头，我的私人助理能通知我吗」 |
| 20:05:37 | 同上 | 助手回复：「不会。这个画面没有‘推送通道’……」 |
| 20:05:59 | 私人主理人 `e58e2c48-…` | 用户抱怨看不到 |

三个专事的 `cabinet/shared/matters.json` 记录在 20:04:40 / 20:05:13 / 20:05:37 全部被写成 `status: "done"`，`summary` 分别是「可以，而且不用搬…」「分两处看，我说明白：」「不会。这个画面没有‘推送通道’…」。

## 根因（已确认）

1. **全系统没有未读模型**：`git grep -n "unread\|lastRead\|lastSeen" -- packages/dsh-smart-assistant/src` 零命中。matter 记录只有 `status/updatedAt/summary`，没有「主人上次看到哪条」。
2. **客厅唯一信号源只看派单生命周期**：`packages/dsh-smart-assistant/src/client/ambient-dock.ts:26-28` 的候选集是 `matter.status ∈ {waiting_approval, done}`，而 `status` 由 `packages/dsh-smart-assistant/src/host/roster-bridge.ts:397-402` 从派单状态推导。专事里一次普通的 用户→助手 轮次不产生任何派单，因此不产生任何信号。
3. **侧栏专事行只认 `waiting_approval`**：`packages/dsh-smart-assistant/src/client/sidebar-slots.ts:17-28`（`waiting` 变量）与 `:55-59`（hover 状态文案）。`done` 一律显示「✓ 已交付」。
4. **语义污染**：`roster-bridge.ts:430-448` 在每个 `turn/end` 把 matter 写 `done`（见 [BUG-098](BUG-098-matter-done-status-means-turn-end-not-delivered.md)），于是「刚回了你一句」被渲染成「已交付」。
5. **结构化提问通道被自己的简报禁用**：三份派单简报都写了「不要反问主人，直接启动」，全链路 `ask_user_question` 调用数为 0。专席只能把问题写进正文，系统因此没有可挂钩的「待回答」事件。

## 复现

1. `pnpm start`，进客厅（私人主理人）。
2. 客厅说两件不相干的事，开两个专事。
3. 进入专事 A，问一句「这版还能怎么改？」，等助手回完。
4. 返回客厅。观察点（全部应被断言）：
   - 侧栏专事 A 行：无红点/未读数字；
   - 输入框上方 dock：最多出现一枚「✓ 专事「A」已交付 / 进入查看」的一次性胶囊，且点 `×` 后不再出现；
   - 专事 A 的卡片：`data-status="done"`，标签「已交付」。

正确行为：客厅 5 秒内出现「A 有新回复 / 待你回答」，点开清零；不依赖手动刷新或重进会话。

## 修复关联

- `packages/dsh-smart-assistant/src/client/ambient-dock.ts:26-28`（候选集与文案）
- `packages/dsh-smart-assistant/src/client/sidebar-slots.ts:17-28`、`:48-62`（专事行与 hover）
- `packages/dsh-smart-assistant/src/client/matter-cards.ts:56-71`（卡片状态）
- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:397-402`、`:430-448`（状态推导与 turn end）
- `packages/dsh-smart-assistant/src/host/cabinet-routes.ts`（state 视图需要新增未读字段）
- `packages/cabinet-core/src/roster/`（matter 记录模型，新增 `lastSeenAt` / `pendingQuestion`）

## 修好定义

1. matter 记录具备 `lastReplyAt` 与 `lastSeenAt`；`lastReplyAt > lastSeenAt` 即「未读」。
2. 客厅在 5 秒内（现有轮询节奏内）对每个未读专事给出可见提示：侧栏专事行徽标 + dock 一枚「N 个专事等你」胶囊，点开对应专事即清零。
3. 专事里助手以问题收尾时（或使用 `ask_user_question` 时），状态不得是「已交付」，必须是「待你回答」。
4. 与 [BUG-098](BUG-098-matter-done-status-means-turn-end-not-delivered.md) 共用状态模型；回归测试覆盖：专事一轮问答 → 客厅未读 +1 → 点开清零。

## 修复记录

已修（commit `feat(matter)` 状态模型与未读信号）：lastReplyAt/lastSeenAt 未读模型 + `/api/cabinet.matter action=seen`；侧栏 data-unread 徽标、hover「有新回复」、dock 按 待你回答/有新回复/等待确认/已交付 分流并列 1/N 计数；三条进入路径（侧栏/dock/卡片）均收敛到 dock 的 auto-clear。ask_user_question 挂起即「待你回答」。回归：专事一轮问答→客厅徽标出现→点开清零（宿主+客户端双用例）。
