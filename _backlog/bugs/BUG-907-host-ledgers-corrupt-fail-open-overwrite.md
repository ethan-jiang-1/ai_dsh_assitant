---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-907：多宿主账本（conflicts/memory-proposals/routines/matters）损坏时按 [] 覆盖活文件

> 严重级别：P1（损坏 fail-open / 数据清空）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
对照已 fail-closed 的 `handleConflict:121`、`growth-coordinator.ts:547`（`BUG-880`），扫全仓 `loadConflicts`/`loadMemoryProposals`/`loadRoutines`/`loadMatters` 写前调用点。

## 现象与现场证据
- `packages/dsh-smart-assistant/src/host/routes/brain-routes.ts:253`（`loadConflicts`）、`:493`、`:647`（`loadMemoryProposals`）。
- `packages/dsh-smart-assistant/src/host/brain-hooks.ts:328,345,643,858,884`。
- `packages/dsh-smart-assistant/src/host/dream-coordinator.ts:831,907`。
- `packages/dsh-smart-assistant/src/host/routine-coordinator.ts:536` 与 `src/host/service.ts:565-566`。
- 虽 `save*` 会调用 `quarantineCorruptFile` 备份旧字节，但上层把非 `ok` 当作 `[]` 后直接写回 `[newItem]`，活账本中其余全部记录从运行态消失。

## 根因（读码确认）
- 缺少统一的“损坏/不可读/逃逸账本拒绝覆盖”守卫，部分新入口修了（`BUG-880`），相邻旧入口仍保持 `res.kind === 'ok' ? res.value : []`。

## 复现
1. 在 `shared/conflicts.json`、`shared/memory-proposals.json`、`shared/routines.json` 或 `shared/matters.json` 注入语法错误或单条非法记录后，触发对应写入接口（如 `pin-memory`、`remember_preference`、`createRoutine`）。
2. 确认活文件被替换为仅包含新记录的数组。

## 修复方案（候选，未选定）
- 方案 A：所有账本写前统一要求 `res.kind === 'ok'`（或显式 `missing`），遇 `corrupt`/`unreadable`/`escaped` 一律拒绝写入并返回 409/500（对齐 `BUG-880`）（代价：需补对应错误提示与单测）。
- 方案 B：在 `save*` 内自动阻断覆盖刚刚 quarantine 的文件（代价：调用方仍误报成功）。
