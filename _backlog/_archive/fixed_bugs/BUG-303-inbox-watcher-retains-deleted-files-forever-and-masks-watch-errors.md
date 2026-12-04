---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-303：`DeskInboxWatcher` 从不剔除已删/移走/置空的 `'new'` 到件，且 `watch` 报错后 `isWatching` 仍假报 `true`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（用户已从 `inbox/` 删除的文件永久滞留于收件箱待办条与面板中，点击拆解将把空文件交给主理人；`watcher` 出错后不复位状态）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/inbox-watcher.ts`））｜状态：排查中

## 现象与现场证据

1. [inbox-watcher.ts](../../../packages/dsh-smart-assistant/src/host/inbox-watcher.ts#L101-L113,L180-L191) `scanNow` 仅枚举现存文件，而第 183/191 行遇不存在或 `size === 0` 时直接 `return`，从未将已消失的 `'new'` 条目从 `this.arrivals` 删除。
2. 第 171–173 行 `w.on('error', ...)` 只打警告不清理 `this.watcher`，导致 `isWatching`（第 61 行）继续返回 `true`。

## 根因（读码确认）

- `this.arrivals` 对 `'new'` 项只增不减且未监听目录异常复位。

## 复现

1. 向 `desk/inbox/` 放入 `q4.csv` 待弹出收件箱卡片后，在 Finder 中把 `q4.csv` 删除。
2. 刷新 `/api/cabinet.state` 触发 `scanNow()`：观察 `inboxArrivals` 仍保留 `status: 'new'` 的 `q4.csv`。

## 修复方案（候选，未选定）

- **方案 A**：在 `scanNow()` 结束对现有 `'new'` 状态记录核对磁盘是否存在且非空普通文件，缺失则从 `arrivals` 移除（或标记消失）并清理旧指纹；在 `w.on('error')` 中关闭并置空 `this.watcher`。
- **方案 B**：点击拆解 (`handleInbox`) 前先校验文件仍存在于 `inbox/`，不存在则返回 404 并清理幽灵记录（代价：需与 `scanNow` 联动才能实时刷新 UI）。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
