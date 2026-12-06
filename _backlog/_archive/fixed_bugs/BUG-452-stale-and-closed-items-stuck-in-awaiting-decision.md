---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-452：「等你拍板 / N 项待定」误抽已关档/已拍板/说明文本，且单调并集导致过时与历史脏项永不清除

> 严重级别：P1（最高优先级「等你拍板」队列严重失真：已作废方案、已拍板结论和历史脏行长期挂在待定计数中）｜发现：2026-12-07（用户截图反馈 + 实查 live `/api/cabinet.state` + 读码确认）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试、`pnpm check` 与 `pnpm cdp:journeys` 均通过 ｜ 去向：none

## 现象与现场证据

- 用户截图红框指出左侧「等你拍板」首位挂着「太太的 BBQ Party · 11 项待定」。
- 实查运行中实例 `GET /api/cabinet.state` 发现：
  1. `mtr-442e0730-5` 的 11 项中首两条竟是 `⛔ 关档（2026-12-06）：本方案整体作废，不再执行。` 与 `已拍板（最终）：执行口径 = A 案…`，另含 `执行提示`、`处置`、`金额口径` 等说明行；
  2. `mtr-b8fad59d-3` 的 5 项首条是 `**已拍板（2026-12-05）**：` 下的已定选档；
  3. `mtr-a169b777-a` 的 20 项中同时滞留新哈希 ID 与老截断顺序 ID（`pi-1..pi-13`）、外专事泄漏项及 `状态：delivered` 等旧脏项。

## 根因（读码确认）

1. [`packages/cabinet-core/src/roster/deliverable-contract.ts`](../../../packages/cabinet-core/src/roster/deliverable-contract.ts) 未识别交付物自述的「已关档 / 整体作废 / `archived` / `delivered`」终态，导致已关档文档因历史段落含「待回填」继续被判 `review`。
2. [`packages/cabinet-core/src/roster/matters.ts`](../../../packages/cabinet-core/src/roster/matters.ts) `extractPendingItems` 与 `isActionablePendingLine` 未跳过已关档文档、未跳过「历史未决项 / 已拍板」子块，也未过滤 `⛔ / 已拍板 / 主人选定 / 执行提示 / 处置 / 金额口径` 等非待决行。
3. `mergePendingItems`（原为 BUG-425 保留部分回答的兄弟项）在所有路径一律做单调只增不减并集，导致从磁盘重读最新交付物时，已删条目、外专事条目、旧截断副本与已被规则剔除的脏行永远无法清出 `pendingItems`。

## 复现

1. 在 `for review` 交付物的 README 写入 `⛔ 关档：本方案整体作废` 与 `状态：archived`，或在「未决事项」下写 `**已拍板**：1. 选档：主人选定 B 档`。
2. 触发 `reconcileActiveMatters` 或回合结束。
3. 左侧「等你拍板」仍计入关档/已拍板声明与旧版本残留脏项。

## 修复方案（选定）

- `deliverable-contract.ts` 新增并导出 `isDeliverableClosedOrVoid(text)`（精准识别主 `状态:` 行的 `archived/关档/作废/superseded/closed` 及紧凑自述作废横幅，同时避免误伤提及「旧方案/系数表作废」的活跃方案）；`classifyDeliverableText` 将已关档/作废及显式 `状态：delivered` 识别为终态 `confirmed`。
- `matter-coordinator.ts` `inspectDeliverables` 当一个交付包的 README 或主文档声明关档/作废时，整包按终态处理不再从其旧正文抽取待决项。
- `matters.ts` 扩展 `isActionablePendingLine` 与 `extractPendingItems`（跳过已关档文档与 `历史未决 / 已拍板` 标题/加粗子块，遇 `待回填/待拍板` 子块恢复抽取）；`mergePendingItems` 新增 `{ replaceDeliverables?: boolean }` 选项——重读磁盘活交付物时按最新文件收敛替换旧 `source === 'deliverable'` 行并保留有效 `reply` 行，未重读（`answeredSinceDelivery` 窗口）仍保留 BUG-425 未答兄弟项，两种模式均过滤非待决脏行与截断前缀副本。

## 修好定义

1. 已关档/整体作废的交付包不再停留在 `pending_confirm` 或产出任何 `pendingItems`；提及「旧方案/系数表作废」的活跃方案不被误判为关档。
2. `**已拍板**` 子块、`### 历史未决项`、`已拍板/选档：主人选定/执行提示/处置/金额口径` 等非待决行不再进入 `pendingItems`。
3. 重读活交付物后，已删待决项、外专事遗留项与旧截断副本被收敛清除，且 `BUG-425/426/434/435` 原有回归全数通过。

## 验收证据

- `tests/core/brain-and-verify.spec.ts` 与 `tests/host/matter-reconcile-and-routine-rmw.spec.ts` 新增 `BUG-452` 完整正反用例（通过）。
- `docs/contracts/data-model.md` 同 diff 更新 `pendingItems` 抽取与收敛契约。
- `pnpm start --fresh` 后实查 live `/api/cabinet.state`：`mtr-442e0730-5` 由 11 项降至 2 项（关档/已拍板全消）、`mtr-a169b777-a` 由 20 项降至 4 项、`mtr-b8fad59d-3` 去掉已拍板选档并保留真实待回填项；`pnpm check` 与 `pnpm cdp:journeys` 全绿。
