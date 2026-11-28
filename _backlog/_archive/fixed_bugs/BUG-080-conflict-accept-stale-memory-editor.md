---
status: 已修
severity: P0
opened: 2026-11-28
---

# BUG-080：「档案与冲突」采纳新观察落盘后，上方编辑器未同步刷新导致后续保存静默覆盖

> 严重级别：P0（阻断）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 经用户授权修复，通过机械门禁 `pnpm check`（69 tests / 17 gates）与无头 Chrome CDP 实机验证（`editorSyncedImmediately === true`，保存不覆盖）｜去向：none（既定数据一致性对齐）
> 可关闭：是

## 症状

在「幕僚与档案 → 档案与冲突」中，当文件下拉框正选中 `shared/MEMORY.md` 时点击某条冲突的「采纳新观察」：
- 后端磁盘 `shared/MEMORY.md` 已正确追加新观察条目，且冲突角标与冲突队列正常清零；
- 但上方文本编辑器（`dsha-file-editor`）仍停留在旧内容，未即时同步（实机 CDP 证据：`runtime/tmp/v2-proto-e2e/shots/14-conflicts-resolved.png` 与 `report.json` 中 `editorSyncedImmediately: false`）。若用户此时继续编辑或点击「保存文件」，会将刚采纳的记忆条目静默覆盖丢失。

## 根因（已确认）

[cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 仅在 `[tab, fileKey]` 变化时调用 `store.readFile(fileKey)` 拉取文本；点击「采纳新观察」执行 `store.resolveConflict(c.id, 'accept_proposed')` 时，仅刷新了 `store.refresh()`（`cabinet.state`），未重新读取当前打开文件的最新磁盘内容回填 `fileText`。

## 复现

1. 在 `shared/conflicts.json` 存在目标为 `shared/MEMORY.md` 的待裁决冲突时，进入「档案与冲突」Tab 并将文件选择器切换至 `shared/MEMORY.md`。
2. 点击「采纳新观察」，观察上方编辑器内容与行数徽章：文本仍为采纳前旧值；再点「保存文件」即可把磁盘上新写入的条目覆盖回旧文本。

## 修复关联

- [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts)（`POST /api/cabinet.conflict` 在 `accept_proposed` 时返回实际落盘的 `writtenFileKey`，覆盖原路径或回落 `shared/MEMORY.md` 两种情况）
- [api.ts](../../../packages/dsh-smart-assistant/src/client/api.ts)（`resolveConflict` 透传返回 `{ writtenFileKey?: string }`）
- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)（采纳新观察成功后比对当前选中 `fileKeyRef`，一致则立即调用 `store.readFile(writtenKey)` 同步 `fileText` 与 `N / 200 行` 计数）
- [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 点击「采纳新观察」（`accept_proposed`）成功后，若当前编辑器打开的文件与该冲突实际写入的目标文件一致（含未匹配时回落到 `shared/MEMORY.md` 的情形），立即重新调用 `store.readFile(fileKey)` 更新 `fileText` 与实时 `N / 200 行` 计数，无需用户手动来回切换文件。
2. 补充 [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 自动化回归测试，并在真机 CDP 复核 `editorSyncedImmediately === true`。

## 验收证据

- 路由单测：[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) 验证直接目标与回落 `shared/MEMORY.md` 均返回准确 `writtenFileKey`；
- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证采纳新观察后编辑器文本与行数徽章（`3 / 200` → `4 / 200`）即时同步，且紧接点击「保存文件」不会覆盖新条目；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-079-081-cdp/report.json`）：采纳前 `4 / 200 行`、采纳后即时更新为 `5 / 200 行` 且 `editorSyncedImmediately: true`，点击「保存文件」后磁盘 `shared/MEMORY.md` 保留新观察条目。
