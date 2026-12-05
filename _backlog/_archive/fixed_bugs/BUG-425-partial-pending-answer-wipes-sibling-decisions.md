---
status: 已修
severity: P0
opened: 2026-12-05
---

# BUG-425：只回复一项待决就清空其余未答项——`pendingItems` 5→3（正确）→0（静默），拍板队列与 UI/会话互相矛盾

> 严重级别：P0（核心「拍板 → 继续推进」闭环丢项：主人答 1 项后，其余未答决策从状态与界面同时消失，刷新/重载也不回来；会话里幕僚却声称它们「继续挂着」）｜发现：2026-12-05（CDP 实机 + 直接 API 双重复现）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 的隔离副本（dev profile，`--port 0`），Chromium 1600×857，2026-12-05。
**对象**：事项「销售团队外出Party与预算申请」（`mtr-b8fad59d-3`，4 项待决）与「太太的 BBQ Party」（`mtr-442e0730-5`，5 项待决）。

1. 直接调用 `POST /api/cabinet.matter`：

   ```json
   {"action":"answer-pending","matterId":"mtr-b8fad59d-3","itemId":"pi-1","answer":"按B档"}
   ```

   HTTP 200 响应里的 matter **正确剩 3 项**：`pendingItems ids = ["pi-2","pi-3","pi-4"]`。

2. 同一页面 100 ms 后 `GET /api/cabinet.state`：该 matter `pendingItems = []`、`status` 从 `pending_confirm` 变 `turned`。此后界面同步变化：
   - 「进展与成果」内联块 `.dsha-pending-row` 从 4 行 → 3 行（短暂）→ 0 行，整块消失；
   - 左栏事项行从「4 项待定」→「等你拍板」→「财务与数据官 隔离执行中进行中…」；
   - 页头胶囊从「待你拍板」→「待你回答」→「执行中」；
   - **全程无 toast、无错误、无「还有 3 项未答」提示**。

3. 会话里幕僚的回复原话反而说其余决策继续挂着（「其他待定项（T2 会所档期与明火许可、T3 押金、T4 会所是否自带桌椅音响）继续挂着」），与 UI/看板状态直接矛盾；用户在界面上已找不到这 3 项，无法作答。

4. 在另一次运行中，交付物被幕僚改写后同一批待决项又整体复活（含刚答过的 `pi-1`），但「进展与成果」块没有重新渲染（`pendingItems` 已回到 4，DOM 仍 0 行），状态与界面继续分裂。
5. **永久性复查（隔离 desk 补丁后，tester B 的 b13/b14b）**：应答 1 项后 ~3s 服务端 `pendingItems = 0`；点「进展与成果」的「刷新」同步为 0 行；再 `Page.reload()`，API 仍 `pendingItems: []`、状态 `active`、「执行中」——**未答的 4 项/12 项不会再回来**。界面可能先保留若干旧行（stale render），但点下去会命中一个服务端已删除的 item。

**证据文件**（scratch，不入库）：
- `runtime/tmp/scratch/r2/evidence/t12/`：`+100ms → n=0` 的时间线截图与 report。
- `runtime/tmp/scratch/r2/evidence/B-matter/b04a.log`、`b04b.log`：两次独立 fresh scene 的轮询时间线与 `answer-pending` 200 响应（剩 4 项）。
- `runtime/tmp/scratch/r2/evidence/B-matter/b04b-before.png`、`b04b-t2.png`：5 行 → 整块消失。
- `runtime/tmp/scratch/r2/evidence/B-matter/b13.log`（14 项答 1 后归零）、`b14b.log`（5 项归零 + 刷新 + reload 仍为 0）、`b14b-after-reload.png`。
- 数据侧：`runtime/harness-home/cabinet/shared/matters.json`。

## 根因（读码确认）

1. [`matter-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) 的 `resolveMatterPendingItems`：
   ```ts
   const answeredSinceDelivery = answeredStamp !== undefined && newestDeliverableAt !== undefined && Date.parse(answeredStamp) >= newestDeliverableAt
   const deliverableTexts = answeredSinceDelivery ? [] : (inspected?.texts ?? [])
   return mergePendingItems(current.pendingItems, extractPendingItems([...deliverableTexts, reply]), false)
   ```
   拍板后 `pendingAnsweredAt` 打上、交付物尚未改写 → `answeredSinceDelivery = true` → 抽取输入只剩 `reply`（本轮 `reconcile` 传 `undefined`，结果为空数组）。
2. [`matters.ts`](../../packages/cabinet-core/src/roster/matters.ts) 的 `mergePendingItems(previous, next, false)` 只遍历 `next` 并返回它；**`previous` 中未出现在 `next` 的项全部被丢弃**（它不是并集，只用于按标签沿用旧 id）。
3. 本轮 `followup()` 写入会话触发 matter 重算（`reconcileActiveMatters`），于是 POST 已落盘的 3 个未答项在 100 ms 内被清成 0。后续只有交付物 mtime 更新、重新从交付物抽取时才可能复活，且前端块不刷新。

## 复现

1. 用 `runtime/harness-home` 副本起 dev 实例，打开事项「销售团队外出Party与预算申请」→「进展与成果」（4 行待决）。
2. 在第一行输入任意决定并点「回复」。
3. 立即连续读取 `GET /api/cabinet.state`：先看到 `answer-pending` 200 里剩 3 项，再看到下一次状态 `pendingItems = []`；界面待决块消失。
4. 也可用 `/api/cabinet.matter` 直接发 `answer-pending`，无需 UI，同样 100 ms 内归零。

## 修复方案（候选，未选定）

- 方案 A：`resolveMatterPendingItems` 在 `answeredSinceDelivery` 时不要把 `current.pendingItems` 与空抽取结果做 merge，而是保留 `current.pendingItems`，仅把本轮 `reply` 新抽出的项并入（按标签沿用 id）。（代价：改一处即可；需补「剩余项不被 turn/end 复活/清空」的回归测试。）
- 方案 B：让 `mergePendingItems` 成为真正的并集：`next` 覆盖同标签项，未匹配的 `previous` 追加保留；再由 `contractConfirmed`/回答账本负责清理。（代价：触及复活语义，须同时验证 BUG-378/420 的既有判据。）
- 方案 C：引入逐项回答账本（已回答 id/标签 + 交付物 mtime），抽取与合并统一按账本过滤。（代价：持久化字段与迁移，工作量最大，但能根治「部分拍板」这一类漂移。）

## 修复方案（选定）

采用「并集合并 + 答复水位」组合，不做逐项账本：

1. `mergePendingItems` 改为按标签沿用旧 id 的**并集**：`next` 中未出现的旧项全部保留，`contractConfirmed` 才整表清空；重复 id 在合并出口统一重发。
2. `resolveMatterPendingItems` 在 `answeredSinceDelivery` 时仍以 `current.pendingItems` 为并集基底，只把本轮 `reply` 新抽出的项并入；交付物重写（mtime 更新）后重新抽取，避免旧项永久冻结。
3. 回归测试补「5 项答 1 项 → 剩 4 项，turn/end、`reconcileActiveMatters`、重载后仍剩 4 项」与「答完最后一项仍清空且不回弹（BUG-378/420 判据不变）」。

## 修好定义

1. 对含 5 个待决项的事项只答复第 1 项后：`answer-pending` 响应、随后 3 秒内轮询、`turn/end`、`Page.reload()` 四个时点的 `pendingItems` 都是剩余 4 项，id 与标签逐项一致。
2. 未答复项不会因 `reconcileActiveMatters` 或会话回合结束而消失；答复消息只从状态中移除被答复的那一项。
3. `contractConfirmed`（交付物自述定稿）仍会清空整表；答复全部项后列表为空且 BUG-378/420 既有断言保持绿。
4. 新增回归测试先红后绿，且 `pnpm test:spec` 相关文件全绿。

## 验收证据

- `pnpm test:spec -- cabinet-host-and-roster matter-reconcile-and-routine-rmw`：新增「答 1 项保留其余 2 项，跨 turn/end 与 reconcile 不回退」与「partial 事项在答复水位内不被空抽取清空」两条回归，先红后绿。
- `mergePendingItems` 改为按标签并集；`contractConfirmed` 仍整表清空，BUG-378/420 既有断言保持绿。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
