---
status: 已修
severity: P1
opened: 2026-12-25
source: e2e
classes: [M4]
---

# BUG-1088：matters.json 损坏重启后状态 API 200 返回 matters: []，界面静默空账

> 严重级别：P1（用户事项整表静默消失，无任何错误提示）｜发现：2026-12-25（e2e）｜状态：已修 ｜ 审查：agent — 修在 state 投影 + client 错误态；host spec 与 SC-01 双证 ｜ 去向：none

## 抓法

Story Charter SC-01（M4 fail-closed）的隔离 e2e pilot：dirty-seed 世界启动 → `api/cabinet.state` 确认 3 条 matters → 停 host → 把 `cabinet/shared/matters.json` 写成截断 JSON（51 bytes）→ 重启 host → 重新打开页面 → 读 `api/cabinet.state` / DOM / 磁盘。

脚本：`runtime/tmp/scratch/story-pilot/story-sc01-corrupt-ledger.ts`；报告 `runtime/tmp/scratch/story-pilot/out/sc01-report.json`；现场 `runtime/e2e/runs/story-sc01-20261225075903-fp59Nr`。

**最早可拦截层**：`loadMatters()` 已返回 `corrupt`；漏在 host 状态投影（`/api/cabinet.state` 没有 `mattersError`）与客户端错误态。该修在 host 状态投影补一条确定性 spec，而不是再加 E2E。

## 现象与现场证据

- 损坏前：HTTP 200，`matters` = 3，`errorKeys` = []。
- 损坏重启后：HTTP 200，`matters` = 0，`errorKeys` = []；DOM 无「损坏 / 无法读取 / error / 失败」字样；左栏「手头的事」整块消失，只剩「幕僚角色」。
- `matters.json` 的损坏字节保持原样（`ledgerUnchanged: true`）——没被覆盖，这点是好的；但读取把「损坏」折叠成了「空账」。
- 截图：`runtime/tmp/scratch/story-pilot/out/sc01-after-restart.png`。

## 根因（读码确认）

- `packages/dsh-smart-assistant/src/host/service.ts` 的 `reloadMattersAndBindings()`：`this.mattersCache = loaded.kind === 'ok' ? loaded.value : []` —— `corrupt` / `missing` 都折叠成 `[]`。
- `/api/cabinet.state`（`state-and-seat.ts`）没有 `mattersError` 字段；对比 BUG-1061 给 `growth-proposals.json` 的 `growthProposalsError` 先例，matters 这条没接上错误面。
- `commitMatter` / `removeMatter` 已有 `if (disk.kind !== 'ok' && disk.kind !== 'absent') throw ... refusing to overwrite`，写侧是 fail-closed；读侧却静默空。

## 复现

1. 在隔离 e2e 世界起 host（dirty seed，`shared/matters.json` 合法）
2. `GET api/cabinet.state` → `matters.length === 3`
3. 停 host，把 `shared/matters.json` 写坏（`{"matters": [{"matterId":"mat-dirty-q4","title":"Q4`）
4. 重启 host，打开页面 → `GET api/cabinet.state` 仍 200 且 `matters: []`，无 `mattersError`，DOM 无错误
5. 也可用上面的脚本一次跑完

## 修复方案（候选，未选定）

- 方案 A：`state-and-seat.ts` 加 `mattersError: true`（与 `growthProposalsError` 同形），客户端显示可读的损坏提示并保留空态降级。代价：要补 client UI + 测试。
- 方案 B：`reloadMattersAndBindings` 保留 `loadMatters` 的 kind，在 state 投影里出错误；同时确认写侧仍拒绝覆盖。
- 方案 C：把 `matters.json` 损坏当 `absent` 自动重建（否决：会静默丢账）。

## 修好定义

- 值域：`matters.json` 为 `ok`/`absent` 时 `mattersError` 不出现；`corrupt`/`escaped`/`unreadable` 时 `mattersError: true`（host spec 断言）。状态仍 200 带旗标，不是 500。
- 表示：旗标只看 `loadMatters` 的 `kind`（`!== 'ok' && !== 'absent'`）；`matters` 数组仍是 host 缓存（损坏时 `[]`），旗标与空列表同时存在。
- 时序：损坏 → host 重启 → 读 state → `mattersError: true` → 看板显示「事项账本读取失败；已保存的事项暂时不显示。」+「重试加载」；损坏字节保持原样；写侧 `commitMatter` 仍拒覆盖。
- 相反证据：`tests/host/growth-state-projection-invariants.spec.ts`（`growthProposalsError` 同形先例）；`reloadMattersAndBindings` 的 `loaded.kind === 'ok' ? loaded.value : []` 折叠是原缺陷；`commitMatter` 已拒绝覆盖。
- 升维：根因是 host→state 的读投影把 `corrupt` 折叠成 `[]`；修在投影 + 客户端错误态，不是再加 E2E。新增 `tests/host/matters-state-projection-invariants.spec.ts`（host 级）作为最早拦截层。
- L1重构：把 `loadMatters` 的读结果显式投影为 `mattersError` 状态旗标（`state-and-seat.ts`），client snapshot 透传，看板在 `mattersError` 时出 `dsha-board-matters-error` 错误提示；同形于 `growthProposalsError`。

## 修复落地证据

- 修复：`state-and-seat.ts` 读 `loadMatters(host.dataDir)` → `mattersError`；`api.ts` snapshot 透传（EMPTY_STATE false）；`action-board.tsx` 在 `mattersError` 时显示 `dsha-board-matters-error`（「事项账本读取失败；已保存的事项暂时不显示。」+「重试加载」）。
- 新 host spec：`tests/host/matters-state-projection-invariants.spec.ts` 1 passed（105.95s，含 import）。
- 端到端复验 SC-01（修后）：`errorKeys` 含 `mattersError`；DOM 出现「事项账本读取失败；已保存的事项暂时不显示。」；`mattersCount` 0；`ledgerUnchanged` true。
- `pnpm typecheck` 5/5；`pnpm lint` 0；`pnpm cdp:journeys` 12/12。
- 审查：agent — 修在 state 投影 + client 错误态；host spec 与 SC-01 双证。
