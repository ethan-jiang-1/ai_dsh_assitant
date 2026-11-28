---
status: 已修
severity: P1
opened: 2026-11-28
---

# BUG-087：「档案与冲突」编辑器切换主 Tab 或采纳冲突时静默清空未保存修改（数据丢失）

> 严重级别：P1（重要）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check`（75 tests / 17 gates）与无头 Chrome CDP 实测（`editorContainsUnsaved: true`、`stillHasDirtyTag: true`）｜去向：none（既定防丢数护栏补齐）
> 可关闭：是

## 症状

用户在「幕僚与档案 → 档案与冲突」编辑记忆文件并处于 `未保存`（`fileDirty === true`）状态时，存在两条日常操作路径会**无任何确认提示直接静默丢失修改**（实机 CDP 证据：`runtime/tmp/v3-elastic-ux/elastic-report.json` `E5`）：
1. 编辑 `USER.md`（显示 `未保存`）后，点顶部主 Tab（如 `审计流水` 或 `席位与工作台`）再切回 `档案与冲突`，编辑器内容被重拉远端文件覆盖，未保存改动归零。
2. 选中并编辑 `shared/MEMORY.md`（未保存）期间，点击下方针对 `shared/MEMORY.md` 的待裁决冲突按钮「采纳新观察」，编辑框里用户未保存的改动被静默替换。

## 根因（已确认）

- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 的 `useEffect(..., [tab, fileKey])` 在 `tab === 'brain'` 时每次切回都无条件重拉 `store.readFile(fileKey)` 并覆盖 `fileText`/`savedText`（且缺竞态取消标志）；顶部 Tab 按钮直接 `setTab(k)`，绕过了脏保护。
- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 的 `acceptConflict` 未检查当前是否存在 `fileDirty`，直接覆写编辑器。

## 复现

1. 打开「幕僚与档案 → 档案与冲突」，在 `USER.md` 末尾追加一行，确认出现 `未保存` 标签。
2. 点击顶部 `审计流水` 再点回 `档案与冲突`，可见刚才追加的行无提示消失。
3. 下拉切换至 `shared/MEMORY.md`，新增一行未保存内容后点击待裁决冲突的「采纳新观察」，编辑器中未保存的手动行无提示被覆盖。

## 修复关联

- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)（新增统一 `confirmDiscard` 守卫覆盖主 Tab 切换、文件下拉切换与 `acceptConflict` 同文件覆写；在途异步竞态时保留未保存草稿并给出 `warn` 提示；`readFile` 副作用补充 `off` 取消标志）
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 在 `tab === 'brain' && fileDirty` 时切换面板主 Tab 先弹 `window.confirm` 二次确认，同时为 `readFile` 副作用补充取消竞态防线。
2. `acceptConflict` 执行前若当前正在查看目标文件且处于 `fileDirty`，先确认后再同步覆盖编辑器内容，避免静默丢失用户正在编写的内容。
3. 补齐客户端单测验证两条路径的 `window.confirm` 行为，实机 CDP 验证不丢失未保存改动且 `pnpm check` 全绿。

## 验收证据

- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 覆盖脏态切换主 Tab 取消留守、脏态采纳冲突取消保留草稿与确认后同步；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-086-089-cdp/report.json`）：`dirtyBefore: true`、`confirmCount: 1`、`editorContainsUnsaved: true`、`stillHasDirtyTag: true`。
