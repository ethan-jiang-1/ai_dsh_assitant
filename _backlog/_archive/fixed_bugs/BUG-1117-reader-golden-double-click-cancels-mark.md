---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M11]
---

# BUG-1117：阅读器「设为范例」没有 busy 锁，双击先开后关把刚设的范例取消

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

## 抓法
- 静态审计（2026-12-27）：读 `client/reader/reader-tab.tsx:186-197` 的 toggleReaderGolden 与表头按钮 `:216-222` 无 busy；同文件的 guide 路径传了 `busy`（session-views 的 renderDeliverableCard）而这里没有；服务端 toggle-golden 是真翻转。

## 最早可拦截层
- 层：client happy-dom（或 CDP 双击）：对 `dsha-reader-golden-<dir>` 触发两次点击（或慢网络下连点），断言只发一次 POST / 保持最终 marked 状态；用 busy 禁用防重复。

## 现象与现场证据
- `reader-tab.tsx:188-197`：`toggleReaderGolden` 直接 `void store.growthOp({action: 'toggle-golden', ...})`，没 lock/busy；表头按钮 `smBtn(..., toggleReaderGolden, {...})` 不带 disabled。
- 服务端 `toggle-golden` 是对 goldenDeliverables 数组的真 toggle。
- 用户双击（或触摸屏两次快速点击）→ 两个成功请求 → 两次 toast「已更新范例标记」→ 最终列表又被删掉（回到 ☆）：用户的「设为范例」动作被静默取消。

## 根因（读码确认 / 假设）
reader 阅读器的 golden 切换按钮没有 busy/single-flight 保护；没有像「现在整理」等动作一样用 lock 或 disabled。

## 复现
1. 打开一份交付的阅读器（右栏）。
2. 快速双击 `dsha-reader-golden-<dir>`（☆ 设为范例）。
3. 观察两次 POST /api/cabinet.growth toggle-golden 均成功、两个 toast；growthTelemetry.goldenDeliverables 最终无该 dir、按钮回 ☆。
4. 期望：一次双击只 toggle 一次（或禁用到请求结束）。

## 修复方案（候选，未选定）
- 方案 A：给 reader 的 golden 加 useBusyLock 并传 disabled 给按钮；与 guide 的 busy 行为一致。
- 方案 B：服务端 toggle 接 `expected` 幂等参数（更重）。方案 A 足够。

## 修好定义
- 值域：单击 → 只发一次 `toggle-golden`；请求未完成时连续点击 → 第二次不产生请求且按钮 disabled；请求完成后可再次点击；失败仍 toast 错误。
- 表示：reader 的 golden 切换用 `useBusyLock` 单飞，表头按钮 `disabled: busy`。
- 时序：点击设为范例 → POST 挂起 → 快速双击第二下被锁挡住 → 请求 resolve 后按钮恢复 → 下一次点击正常 toggle。
- 相反证据：`ui-risk-and-concurrency-invariants.spec.ts` 的 BUG-945 toggle-golden 失败 toast 测试保持；guide 路径原先没有 busy（复核证伪），本次与 reader header 一起接入 `useBusyLock`；新增 `rapid double-click on the reader golden button sends only one toggle request (BUG-1117)` 与 `rapid double-click on the guide golden button also sends only one toggle request (BUG-1117)`。
- 升维：服务端 toggle 不是幂等设置，客户端必须用与其他动作同一 `useBusyLock` 单飞原语防止二次翻转。
- L1重构：reader tab 与 guide 均引入 `useBusyLock`，golden toggle 包在 lock 内并把 busy 传给按钮（reader header / `renderDeliverableCard`），删除裸 `void store.growthOp`。

## 修复关联
- 改动：`src/client/reader/reader-tab.tsx` 的 reader header 与 guide golden toggle 都接入 `useBusyLock`，按钮传 `disabled: busy`（guide 通过 `golden.busy`）。
- 红：`pnpm exec tsx checks/test/run.ts tests/client/ui-risk-and-concurrency-invariants.spec.ts` → 新增 BUG-1117 用例失败（reader 双击发 2 次 toggle）；guide 用例在复核补测时失败。
- 绿：同命令 → 30 passed，含 reader 与 guide 两个 `rapid double-click ... (BUG-1117)` 用例（双击只 1 次 POST、请求中按钮 disabled、resolve 后恢复）。
- 兄弟面：BUG-945 的 toggle-golden 失败 toast 测试保持；`growth-slots.spec.ts` guide 单击测试保持；两个入口共用同一 busy 原语。
