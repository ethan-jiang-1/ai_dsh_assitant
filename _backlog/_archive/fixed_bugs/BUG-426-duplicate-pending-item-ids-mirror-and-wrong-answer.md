---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-426：待决项 id 重复（`pi-4` 出现两次）——两行输入联动、回复投错问题标题、一次删两条

> 严重级别：P1（主人对「状态：for review」行作答，实际被记成回答「口径冲突提示」行；另一条决策被静默删除。核心拍板动作落到错误问题上）｜发现：2026-12-05（CDP 实机双场景复现）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本，Chromium 1600×857。

1. 打开「太太的 BBQ Party」→「进展与成果」。块头写「待你拍板 / 回填 5 项」，但 5 行里有两行共享同一 id：
   - 行 4：`口径冲突提示：shared/MEMORY.md 中另有一条「芭比主题派对…」…`
   - 行 5：`状态：for review（草案可执行，数字待回填）`
   - 两行的 `data-testid` 完全相同：`dsha-view-pending-input-pi-4` / `dsha-view-pending-send-pi-4`（`querySelectorAll` 各返回 2 个）。
   - 数据侧 `matters.json`：`pendingItems ids = ["pi-1","pi-2","pi-3","pi-4","pi-4"]`；「芭比主题派对策划」14 项里同样出现两个 `pi-4`。后续复测更严重：芭比事项 17 项里 `pi-6`、`pi-7`、`pi-8` **各出现两次**（不同 label），即不止一对碰撞。

2. 在**第 5 行**（「状态：for review」）输入 `按 A 案，口径定为 BBQ 聚会`：第 4 行输入框同步显示相同文字（回答状态以 `matterId:item.id` 为键，两行共用 `pi-4`）。

3. 点第 5 行的「回复」，抓到的请求是 `{"action":"answer-pending","itemId":"pi-4","answer":"按 A 案，口径定为 BBQ 聚会"}`，响应 200 后 `pendingItems = ["pi-1","pi-2","pi-3"]`：**两行 pi-4 一起被删**（5 行 → 3 行）。

4. 写进事项会话的用户消息标题是**第 4 行**的文案：`[专事待决项回复] 口径冲突提示：shared/MEMORY.md 中另有一条「芭比主题派对…」…`。即：对「状态」行的回答被记到「口径冲突」问题上，真正的口径冲突结论未被回答却从队列消失。

**证据文件**（scratch，不入库）：
- `runtime/tmp/scratch/r2/evidence/B-matter/b05.log`、`b05-dup-typed.png`（一行输入两行同步）、`b05-dup-after-click.png`（两行同时消失、剩 3 项）、`b05-dup-conv.png`（会话标题为另一行）。
- `runtime/tmp/scratch/r2/evidence/F-keys3/02-b2-typed-both.png`、`03-b3-after-answer.png`、`run.log`：芭比事项 `pi-6` 双行、输入镜像、回复后两条一起消失（17→12）。
- `runtime/harness-home/cabinet/shared/matters.json`（pi-4 重复）。

## 根因（读码确认）

1. [`matters.ts`](../../packages/cabinet-core/src/roster/matters.ts) `extractPendingItems` 每次调用都从 `out.length + 1` 重新发号（`id: pi-${out.length+1}`）；不同调用（交付物 A、交付物 B、回复）各自从 `pi-1` 起，天然会撞号。
2. 同文件 `mergePendingItems` 只按**标签**把旧 id 沿用给新项，从不校验 id 唯一性；未匹配到旧标签的新项保留自己的 `pi-N`，于是与前面保留下来的同号项共存。
3. 前端 [`cards.ts`](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) `renderMatterPendingBlock` 用 `key={item.id}`、回答状态用 `matterId:item.id`、按钮 testid 用 `item.id`；宿主 [`matter-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) `answerMatterPendingItems` 用 `items.find(item => item.id === input.itemId)` 定位、用 `filter(item => item.id !== input.itemId)` 删除——重复 id 因此同时命中两行。

## 复现

1. 打开含重复 id 待决项的事项（如「太太的 BBQ Party」或「芭比主题派对策划」）→「进展与成果」。
2. 在第二个 `pi-4` 行（「状态：for review…」）输入任意文字，观察第一行同时被填充。
3. 点第二个 `pi-4` 行的「回复」。
4. 观察：`pendingItems` 少 2 项；会话里新增消息的标题是第一个 `pi-4` 行的文案；被删的两行中有一条从未被用户作答。

## 修复方案（候选，未选定）

- 方案 A：抽取时不再用 `pi-${out.length+1}`，改为全局唯一 id（`crypto.randomUUID()` 或带 `source + 单调序号` 的稳定键），合并时保留旧 id 但拒绝重复。（代价：改动最小的发号点；历史数据需要一次性去重迁移或在读取时补号。）
- 方案 B：`mergePendingItems` 末尾做 id 去重：重复 id 的后来项重新发号，并同时按标签去重。（代价：解决新数据；已有 `matters.json` 需迁移，否则历史事项仍重复。）
- 方案 C：前端与宿主都改用「标签哈希」作为行身份，id 仅作展示。（代价：触碰回答协议与持久化，迁移面最大。）

## 修复方案（选定）

采用「稳定唯一 id + 全链路去重」：

1. `extractPendingItems` 的 id 改为基于规范化标签的稳定哈希（`pi-<8 hex>`），同一标签跨多次抽取得到同一 id，不同标签不再共享 `pi-N`。
2. `mergePendingItems` 出口强制 id 唯一：同标签沿用旧 id，冲突 id 重发；同一标签只保留一项。
3. `pendingItemsOf`（`matters.json` 读取）对历史重复 id 就地重发、对重复标签去重，因此历史事项无需手工迁移即可恢复「一行一 id」。
4. 前端与宿主继续以 `item.id` 定位/删除，但 id 已唯一；补「不同标签不撞号」「同标签沿用旧 id」「重复 id 数据读取后唯一」三条回归。

## 修好定义

1. `extractPendingItems` 对两组不同标签返回的 id 集合无交集；同一标签重复抽取 id 稳定不变。
2. `mergePendingItems` 无论输入是否含重复 id，输出所有 `id` 唯一，且同标签项沿用 `previous` 的 id。
3. `loadMatters` 读到 `pendingItems` 含重复 id（如两个 `pi-4`）时，输出 id 唯一且行数不减少（仅补号，不丢项）。
4. 回归测试覆盖上述三条并先红后绿；`answerMatterPendingItems` 按 id 删除只删一行。

## 验收证据

- `pnpm test:spec -- bug-109-114-contracts`：新增「不同标签 id 不撞号 / 同标签跨抽取 id 稳定 / 历史重复 id 读取后唯一且不丢行」三条回归。
- `pnpm test:spec -- cabinet-host-and-roster`：BUG-425 场景断言 3 个待决项 id 互不相同，答复一项只删一项。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
