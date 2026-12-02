---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-159：`reconcileActiveMatters`（BUG-125 工作区实现）在每次 `/api/cabinet.state` 轮询时抹除待答标记与回复态待决项、复活已答复项，且干净启动非幂等重写 `matters.json`

> 严重级别：P1（工作区待提交实现直接回归 BUG-097 / BUG-110 并违背 BUG-125 幂等性修好定义）｜发现：2026-12-02（RE-03 探索式测试 E2 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
当前工作树中尚未提交的 `reconcileActiveMatters()`（[roster-bridge.ts:769-811](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L769-L811) 与 [cabinet-routes.ts:198](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L198)）在每次 `GET /api/cabinet.state` 轮询时无条件按磁盘交付物覆写专事状态，实测触发四项严重回归：抹除 `ask_user_question` 提醒、秒级复活主人刚通过「一键按默认确认」消解的待决项、清空回复态待决项并将新开 `active` 专事降为 `turned`，且在完全干净的 home 上每次重启都会重写 `matters.json`。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-03-reconcile-and-concurrency.ts`（CASE 3A–3D）实测输出：

1. **抹除 `ask_user_question` 待回答标记（CASE 3A，回归 BUG-097）**：无交付物且 `pendingQuestion: true` 的专事经一次 `GET /api/cabinet.state` 后变为 `{ status: 'turned', pendingQuestion: false }`。
2. **秒级复活主人已答复的待拍板项（CASE 3B，回归 BUG-110）**：调用 `POST /api/cabinet.matter { action: "answer-pending" }` 刚将专事置为 `{ status: 'turned', pendingItemsCount: 0, pendingQuestion: false }`，紧接着一次 `GET /api/cabinet.state` 即倒回 `{ matterStatus: 'pending_confirm', pendingItemsCount: 2, pendingQuestion: true }`。
3. **抹除回复态待决项并将新开专事降为 `turned`（CASE 3C）**：`replyPendingCount: 1 -> 0`，刚创建的 `newMatterStatus: 'active' -> 'turned'`。
4. **干净 home 每次启动非幂等重写 `matters.json`（CASE 3D，违背 BUG-125 验收标准）**：`loadMatters()` 读出 `pendingQuestion: undefined`，`reconcileActiveMatters()` 写回 `pendingQuestion: false`，`sameMatterState` 严格全等判定不同，返回 `changed = 1 | file bytes changed?: true`。

## 根因（读码确认）

1. [roster-bridge.ts:785-802](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L785-L802)：无条件用 `pendingItems.length > 0` 覆写 `pendingQuestion`（擦除 `ask_user_question`），以 `reply = undefined` 重提 `pendingItems`（擦除 `source: 'reply'` 项），未记录「已答复待专席落盘」水位导致磁盘旧草稿反压刚提交的 `answer-pending`，且对尚无交付物的新建 `active` 专事直接 `resolveDeliveredStatus(false, undefined)` 落成 `turned`。
2. [roster-bridge.ts:127-134](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L127-L134) 与 [matters.ts:151](../../packages/cabinet-core/src/roster/matters.ts#L151)：`loadMatters` 省略非 `true` 的 `pendingQuestion`（反序列化为 `undefined`），而 `sameMatterState` 做 `a.pendingQuestion === b.pendingQuestion` 严格比较导致 `undefined !== false`。

## 复现

1. 在当前工作树执行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-03-reconcile-and-concurrency.ts`。
2. 观察 CASE 3A–3D 全部四组输出。

## 修复方案（选定）

- **方案 A（推荐：保留运行时实时态 + 仅在交付物存在且更新时回检 + 布尔归一化）**：`sameMatterState` 改为 `(a.pendingQuestion === true) === (b.pendingQuestion === true)` 且写盘仅在 `true` 时写入键；无交付物时保留 `active` 状态、`ask_user_question` 置位的 `pendingQuestion` 及 `source === 'reply'` 的 `pendingItems`；`answerMatterPendingItems` 记录答复时间戳/已答复快照，仅在交付物文件 mtime 晚于答复时间（或启动首次迁移无答复记录）时重新从草稿抽取待决项。代价：需在 `MatterRecord` 或运行态维护交付物回检水位。
- **方案 B（仅在启动时与交付物 mtime 变更时回检，移出 `GET /api/cabinet.state` 热路径）**：避免高频轮询覆盖运行时状态，同时修复 `sameMatterState` 布尔归一化与无交付物专事保护。优点：彻底消除轮询竞态与 I/O；缺点：用户手工改写草稿文件需靠 mtime 变更感知。

## 修好定义

1. 回检不擦除 `pendingQuestion === true`（`ask_user_question` 的待答状态只有回合结束能清）。
2. 已有交付物且记录 `updatedAt` 晚于最新交付文件 mtime 时，视为「已答复待落盘」，不把旧草稿里的待拍板项重新塞回。
3. 尚无交付物的新建 `active` 专事不会被降级成「对话中」。
4. `pendingQuestion` 的 `undefined` 与 `false` 视为同一状态，避免读一次写一次。
5. 测试：fresh active 保持 active 且 pendingQuestion 保留；已答复事项不回生；旧记录仍会被重提。

## 验收证据

- 代码：`reconcileActiveMatters` 对无交付物的 `active` 保持 `active`；`pendingQuestion` 取「原值 true ∪ 现有条目」；新增「最新交付文件 mtime vs 记录 updatedAt」水位，晚于文件即视为已答复、不重提条目；`sameMatterState` 把 `undefined`/`false` 归一。
- 单测：`tests/host/matter-reconcile-and-routine-rmw.spec.ts` 三个事项分别验证 fresh active 不回退、已答复不回生、旧记录仍重提。
