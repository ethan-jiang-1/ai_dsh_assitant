---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-318：`/cabinet-diagnostics` 对损坏的 `conflicts`/`proposals` 文件报 `0`，且 `taint` 将活跃专事标作 `current-unbound` 并遗漏子代理

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P2（诊断自检命令掩盖损坏侧车故障、也不展示专事与其名下幕僚子代理的真实污点态）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/diagnostics-command.ts`））｜状态：排查中

## 现象与现场证据

1. [diagnostics-command.ts](../../../packages/dsh-smart-assistant/src/host/diagnostics-command.ts#L125-L135) `conflictsRes.kind === 'ok' ? ... : 0` 对 `'corrupt'` 报数字 `0`。
2. 第 93–116 行 `taint` 仅遍历 `manifest.seats` + `currentSessionId`，在专事内运行 `/cabinet-diagnostics taint` 把自身标为 `current-unbound` 且不列专事与子代理血缘污点。

## 根因（读码确认）

- 诊断指令停留在 V2 仅席位时代，未接入 V5 `matters`、`specialistChildren` 与 `corrupt` 诊断区分。

## 复现

1. 破坏 `shared/conflicts.json` 或进入一个专事执行 `/cabinet-diagnostics` / `/cabinet-diagnostics taint`。
2. 观察输出结果报 `pendingConflicts=0` 与 `current-unbound`。

## 修复方案（候选，未选定）

- **方案 A**：对 `corrupt` 文件明确输出 `corrupt (<reason>)`；`taint` 枚举并标注各 `matter` 与其关联 `specialistChildren` / `parentChainOf` 实际污点态。
- **方案 B**：同步在 `summary` 输出 `inboxWatcher` 时先主动刷新或标注缓存状态（代价：增加一行诊断输出）。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
