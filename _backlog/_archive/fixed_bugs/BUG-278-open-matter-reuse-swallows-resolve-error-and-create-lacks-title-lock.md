---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-278：`openMatter` 复用吞掉 `resolveAgent` 失败并覆写并发变更，新建缺按标题互斥锁与失败回滚致重复建事

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（同名专事在同一步骤并发调用时创建两份活跃专事；复用已有专事遇会话加载失败时静默吞错却返 `reused: true` 并翻活状态）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2039-L2055) 复用路径仅在 `!('error' in resolved)` 时发 followup，失败时既不报错也不写日志，仍把 stale `...existing` 写盘改为 `'active'` 且返回 `{ ok: true, reused: true }`。
2. 新建路径（2027–2136 行）无归一化标题 `single-flight` 锁；若 `rename`（2075 行）或 `resolveAgent`（2117 行）失败，已建会话/僵尸 `'active'` 记录残留在工作区与 `matters.json`。

## 根因（读码确认）

- 跨多步 `await` 缺标题级串行锁与补偿清理，`resolveAgent` 失败分支被隐式忽略。

## 复现

1. 主模型同轮对同一 `title` 连续调用两次 `cabinet_open_matter`：创建 2 个同名活跃专事及会话。
2. 删除/损坏某活跃专事磁盘会话再以同标题复用：返回 `reused: true` 且状态翻 `'active'`，实际追加简报从未送达。

## 修复方案（候选，未选定）

- **方案 A**：按归一化标题维护 in-flight `Promise` 互斥（排队后后者直接进入复用）；复用路径 `resolveAgent` 报错时返回结构化失败且写回前重读最新 `MatterRecord`；新建失败时归档清理中途建出的会话。
- **方案 B**：将 `cabinet_open_matter` 的 `isConcurrencySafe()` 明确设为 `false` 阻止单步并发调用（代价：无法彻底解决不同来源并发）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
