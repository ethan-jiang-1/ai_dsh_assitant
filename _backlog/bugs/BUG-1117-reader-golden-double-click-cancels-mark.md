---
status: 排查中
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M11]
---

# BUG-1117：阅读器「设为范例」没有 busy 锁，双击先开后关把刚设的范例取消

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：排查中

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
