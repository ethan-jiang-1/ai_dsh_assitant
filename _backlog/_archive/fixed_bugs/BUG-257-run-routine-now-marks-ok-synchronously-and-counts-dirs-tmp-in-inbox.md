---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-257：`runRoutineNow` 未等执行即写死 `lastStatus: 'ok'`，且 `deskInboxFiles()` 把空目录和 `.tmp` 计入收件箱

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 在 `runRoutineNow` 中，宿主尚未真正收到对应席位执行完成回执前（第 1584 行），就在构建结果阶段同步将 `lastStatus` 写死为 `'ok'`、并将 `lastSummary` 写死为 `'… · 已派发至 <席位>'`（随后的 `POST /api/cabinet.routine` 返回给前端后即按绿色成功态展示），即便后续该席位会话报错、中断或模型超限失败，例行任务仍记录为 `'ok'`。
2. `runRoutineNow` 使用的 `deskInboxFiles()`（第 1509–1516 行）仅用 `readdirSync(root).filter(name => !name.startsWith('.'))` 枚举条目，没有像 `DeskInboxWatcher` 那样校验 `lstatSync().isFile()`、`size > 0` 以及 `.tmp` / `.part` / `.crdownload` 忽略后缀，导致收件箱里只有空子目录或未写完的临时文件时也会触发 `desk-inbox` 例行任务派发。

## 复现线索

1. 源码位置：
   - [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1509-L1516) `deskInboxFiles`。
   - [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1577-L1589) `runRoutineNow` 提前写入 `lastStatus: 'ok'`。
2. 隔离 CDP 探针（`explore_r3.mjs`）调用 `POST /api/cabinet.routine { action: "run", id: "dirty-disabled-seat-routine" }` 即时响应即已写入 `lastStatus: "ok"` 与 `"手动试跑（本来触发方式：手工触发（中文标签）） · 已派发至 财务与数据官"`。

## 修复方案（候选，未选定）

- `runRoutineNow` 在派发阶段先记录 `'running'` / `'dispatched'` 或在收到会话 `turn/completed` / `turn/error` 事件后再回写最终 `lastStatus` 与 `lastSummary`。
- 抽出共享收件箱过滤辅助函数供 `DeskInboxWatcher` 与 `deskInboxFiles()` 复用，统一排除目录、0 字节文件与下载/编辑临时后缀。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
