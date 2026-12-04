---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-289：`cabinet-routes` 提案/冲突/承诺/文件四条路由跨 `await writeBrainFile` 无锁读写改写，并发请求互相覆盖记忆与侧车状态

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（并发确认两条提案或两条冲突时，后者基于 `await` 前旧快照落盘会抹掉前者写入 `USER.md` 的条目与 `applied` 状态）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`））｜状态：排查中

## 现象与现场证据

1. [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L708-L721)（`handleFile`）、第 733–772 行（`handleConflict`）、第 945–1011 行（`handleMemoryProposal`）与第 1235–1259 行（`handleCommitments`）均在 `await writeBrainFile(...)` 之前读取 JSON/Markdown，写盘返回后再基于旧快照覆盖。
2. 四条路径均无按目标文件或侧车路径的串行互斥队列，也未与 `consolidateSessionNow` / `remember_preference` 互斥。

## 根因（读码确认）

- 路由处理函数之间及与后台写入器之间缺少单队列/按路径 AsyncMutex 串行保护。

## 复现

1. 使用 `Promise.all` 并发调用两次 `POST /api/cabinet.memory-proposal` 分别确认针对 `USER.md` 的 `p1` 与 `p2`。
2. 观察磁盘 `USER.md` 丢失先完成一条的记忆条目，`memory-proposals.json` 状态退回 `pending`。

## 修复方案（候选，未选定）

- **方案 A**：在 `CabinetHostService` 提供共享 `withBrainWriteLock(keyOrGlobal, fn)` 异步互斥锁，由路由、`pin-memory`、`remember_preference` 与 `consolidateSessionNow` 共同持有。
- **方案 B**：至少在每个侧车文件与脑文件读-改-写区间外包单进程锁并在 `await` 后重读最新 JSON 合并单条修改（代价：无锁竞争下零额外开销）。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
