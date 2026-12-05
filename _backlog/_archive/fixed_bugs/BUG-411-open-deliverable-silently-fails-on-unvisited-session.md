---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-411：点击未访问过会话的交付物卡片时，`openDeliverableInReader` 触发竞态静默吞错，右栏阅读器完全打不开

> 严重级别：P1（从「我的幕僚 → 交付物」点击某专业幕僚产出的交付物时，仅切换进聊天窗口、右栏阅读器静默失灵且零报错提示）｜发现：2026-12-05（读码交叉核对 `vendor/dsh` 确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 刷新浏览器后（此时仅挂载过主理人会话，财务/调研等专席会话虽有持久化 `currentSessionId` 但尚未在当前标签页渲染过），进入「我的幕僚 → 交付物」点击一份由财务/调研专席产出的交付物卡片。
- 页面切换到该专席会话后，右侧边栏的「溯源阅读」并未打开，且无任何 Toast 或报错反馈，用户仿佛点击了一个坏按钮。

## 根因（读码确认）
- [`vendor/dsh/packages/client/ui-sidebar-right/src/client/index.ts`](../../../vendor/dsh/packages/client/ui-sidebar-right/src/client/index.ts) 第 134–145 行：`sr.mounted`（`show(sessionId)`）在 React 渲染新会话的 `RightbarSeat`（调用 `adopt(sessionId, store)`）**之前**同步变更并通知订阅者。
- [`vendor/dsh/packages/client/ui-sidebar-right/src/client/service.ts`](../../../vendor/dsh/packages/client/ui-sidebar-right/src/client/service.ts) 第 723–733 行：`openTab` 调 `this.require()`，在 `this.adopted.get(sessionId)` 尚未就绪时直接抛出 `Error('sidebarRight: no session surface is mounted')`。
- [`packages/dsh-smart-assistant/src/client/reader-tab.ts`](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts) 第 24–37 行：订阅 `sr.mounted` 后在 `check()` 内**同步**置 `done = true; unsub?.()` 并调用 `openNow()`，而 `openNow()` 把 `sr.openTab(...)` 包在 `try { ... } catch { /* noop */ }` 里——异常被当场吞掉、订阅已注销、不再重试，导致阅读器静默打开失败。

## 复现
1. 确保有某专席（如财务与数据官）拥有持久化 `currentSessionId` 且产出过交付物；刷新整个浏览器页面（勿先点开该专席会话）。
2. 进入「我的幕僚 → 高级设置 → 交付物」，点击该专席产出的交付物卡片。
3. 观察：页面仅切至该专席对话，右侧边栏未展开「溯源阅读」，控制台与界面均无错误提示。

## 修复方案（候选，未选定）
- 方案 A（统一延迟到 `requestAnimationFrame` + 对 `no session surface is mounted` 做有界重试并报错兜底）：在 `reader-tab.ts` 的两个分支都通过 `rAF` 调度，若 `sr.openTab` 抛出未 adopt 异常则在 `sr.mounted === sessionId` 条件下按帧重试至最多 2000ms，超时仍失败则弹警告 Toast。代价：改动局限于 `reader-tab.ts`，极轻量。
- 方案 B（挂起队列在目标会话右栏挂载时消费）：把待打开目标写入挂起槽，由会话级挂载 effect 确认右栏可用后触发 `openTab`。代价：彻底零轮询/rAF 竞态，但需跨槽位接线。

## 修好定义

- openDeliverableInReader 在目标会话挂载但右栏 surface 未就绪时报 no session surface 时自动 rAF 有限次重试，并给失败/超时分支加上 Toast 提示不再静默吞错。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 4 · Wave 4）
- 关联验证套件：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
