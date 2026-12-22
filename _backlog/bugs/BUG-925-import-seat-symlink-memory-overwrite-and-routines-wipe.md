---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-925：importSeatPackage 零软链校验、静默覆写遗留 MEMORY/SOUL，且 unreadable/escaped routines 回落 [] 清空

> 严重级别：P1（软链逃逸 / 静默覆写（BUG-869/860 邻格））｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
围绕 Round-5 `BUG-869`/`BUG-860` 审计 `packages/dsh-smart-assistant/src/core/roster/portability.ts:307,317,360,363-395`。

## 现象与现场证据
- 源码 `portability.ts:363-395` 直接对 `<dataDir>/advisors/<targetId>` 执行 `mkdirSync` / `atomicWriteFileSync`（覆盖遗留 `SOUL.md`/`MEMORY.md`）且未检查软链。
- 仅判断 `loadRoutines(dataDir).kind === 'corrupt'`（`BUG-869`），遇 `unreadable`/`escaped` 仍回落 `[]` 覆写 `shared/routines.json`。
- 行 307/360 调用 `loadEffectiveCabinetManifest`/`validateCabinetManifest` 未传宿主 `boundaries`（`dshHome`/`userHome`）。

## 根因（读码确认）
- 导入路径未复用 `writeSeatYaml` 的软链检查，且 `ReadResult` 分支枚举未覆盖 `unreadable`/`escaped`。

## 复现
1. 将 `<dataDir>/advisors/<targetId>` 设为软链（或预留旧 `MEMORY.md`），或在 `routines.json` 触发 `EACCES`/软链后执行 `cabinet-cli import-seat`。

## 修复方案（候选，未选定）
- 方案 A：导入前用 `lstatSync` 检查目标目录与文件无软链、拒绝静默覆写既有 `MEMORY.md`/`SOUL.md`，且 `loadRoutines` 仅在 `missing` 时视作 `[]`，其余非 `ok` 全拒（代价：小幅改动，补负例测试）。
- 方案 B：仅修 `loadRoutines` 非 `ok` 判定与软链检查，保留覆写确认 flag（代价：需新增 CLI flag）。
