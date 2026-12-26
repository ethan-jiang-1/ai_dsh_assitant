---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M11, M8]
---

# BUG-1108：停靠栏动作失败把全局 error 置上，看板与进展页误报「数据加载失败」

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

## 抓法
- 静态审计（2026-12-27）：对照 `ambient-dock.tsx:65-75` 的 `run()` 与 `action-board.tsx:663-664`、`session-views.tsx:193-194` 对 `state.error` 的消费；`store.setError` / `projectCabinetLifecycle` 把同一个 `error` 当作数据加载失败。

## 最早可拦截层
- 层：client happy-dom：让 dock 的某个 prop action reject（或返回 conflictQueued→抛错）→ 断言只出现 dock 局部错误，看板不得出现「看板数据加载失败」；现有的「失败后等 6s 轮询」不算恢复。

## 现象与现场证据
- `ambient-dock.tsx:68-75`：`run(work)` 的 catch 里同时 `setDockErr(m)` 与 `store.setError(m)`。
- `action-board.tsx:663-664` 的 `hasErr` 来自 `projectCabinetLifecycle(state)`（把 `state.error` 视为 boot_error）→ 同时渲染「看板数据加载失败，当前可能不是最新。重试加载」；`session-views.tsx:193-194` 同样展示 `dsha-view-state-error`。
- 实例：提案 confirm 时 `resolveMemoryProposal` 返回 `{conflictQueued:true}` → `ambient-dock.tsx:210-211` 抛「已冻结为记忆冲突，尚未写入。」→ 被 `run` 捕获 → 全局面板一起报加载失败；其实这次 state 加载完全正常。
- 下一次 `store.refresh(true)` 成功时 `error` 才被清掉（轮询 ≤6s）——用户看到的是假的数据加载失败。

## 根因（读码确认 / 假设）
`run` 的 catch 只该写 dock 局部错误（setDockErr / toast）；除非确实要拿全局错误做更醒目的通知，不该复用数据加载失败的 `state.error` 通道。

## 复现
1. Lobby 有一个 pending（非 untrusted）memory 提案，confirm 会命中已有同题条目并排队 conflict。
2. 点 dock 的「确认」(`dsha-dock-mem-confirm`)：dock 显示「已冻结为记忆冲突，尚未写入。」
3. 同一屏看左栏/进展页：出现「看板数据加载失败，当前可能不是最新。」+「重试加载」；而 state 接口 200。
4. 约 6 秒后轮询成功才消失。期望：动作失败只出动作级提示，不出现数据加载失败。

## 修复方案（候选，未选定）
- 方案 A（最小）：`run` 的 catch 删掉 `store.setError(m)`，只保留 `setDockErr` + toast。
- 方案 B：把 `store.error` 拆成 `loadError | actionError` 两个通道，只有 loadError 能触发布局级错误条。

## 修好定义
- 值域：dock 动作 reject / 返回 `conflictQueued` → 只出现 dock 局部错误（`dsha-dock-error`），`store.state.error` 保持 undefined，看板/进展页不出现 `dsha-board-error` / `dsha-view-state-error`；真正的 state 加载失败仍设置 `state.error` 并渲染加载失败提示。
- 表示：动作错误通道 = dock 局部 `dockErr`；数据加载错误通道 = store `error`，两者互不写入。
- 时序：dock 动作失败 → 全局 error 不变 → 看板仍显示已加载数据；关闭 dock 错误只清 dockErr；下一次 state refresh 正常成功不掩盖真实加载错误。
- 相反证据：现有 `projectCabinetLifecycle` / board load error 测试与 `ui-risk` 中 dock 测试保持；新增 `a dock action error stays local and never sets the global load error (BUG-1108)`。
- 升维：action error 与 load error 是两个语义通道，复用全局 state.error 会把动作失败误报成数据加载失败；从 dock 的 run/close 路径移除对 `store.setError` 的写入。
- L1重构：ambient-dock 的 `run` catch 仅 `setDockErr`，并删除 `run` 开始与错误关闭按钮中的 `store.setError` 写入，让全局 error 只由 refresh 路径拥有。

## 修复关联
- 改动：`src/client/conversation/ambient-dock.tsx` 的 `run` catch 只 `setDockErr`，移除 `run` 开始与错误关闭按钮里的 `store.setError` 调用。
- 红：`pnpm exec tsx checks/test/run.ts tests/client/ui-risk-and-concurrency-invariants.spec.ts` → 新增 BUG-1108 用例失败（dock 动作失败把 `store.error` 置成动作错误）。
- 绿：同命令 → 30 passed，含 `a dock action error stays local and never sets the global load error (BUG-1108)`（动作错误后 `state.error` 保持 undefined；真实 load error 在关闭 dock 错误后仍保留）。
- 兄弟面：`contract/api.ts` 的 refresh 路径继续拥有 `state.error`；board/progress 的 load-error 投影测试保持；dock 其他动作共用同一 `run`。
