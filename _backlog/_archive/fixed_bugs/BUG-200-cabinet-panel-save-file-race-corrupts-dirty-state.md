---
status: 已修
severity: P2
opened: 2026-12-03
---

# BUG-200：`CabinetMainPanel` 保存文件未校验当前选定文件键，保存途切换文件会错把 `savedText` 覆盖并虚假标绿/标脏

> 严重级别：P2（文件编辑器脏态指示错误）｜发现：2026-12-03（Charter c4 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

`packages/dsh-smart-assistant/src/client/cabinet-panel.ts:211`（`createCabinetPanel`）在点击保存后执行 `store.saveFile(fileKey, fileText).then(() => setSavedText(fileText))`，回调未检查请求返回时当前选中的文件（`fileKeyRef.current`）是否仍是发起保存时的那个文件。若用户在保存请求返回前切换 `<select data-testid="dsha-file-select">` 到另一份文件，`USER.md` 保存完成会把旧文件内容写进 `savedText`，导致刚加载的干净 `shared/MEMORY.md` 立即显示「未保存」（`dsha-file-dirty`）。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c4/c4-repro.spec.ts`（`Repro 7`）：

```sh
pnpm exec vitest run --config runtime/tmp/explore-c4/vitest.config.ts runtime/tmp/explore-c4/c4-repro.spec.ts
```

1. 选中 `USER.md` 并修改后点保存（请求挂起）；
2. 切换文件下拉框至 `shared/MEMORY.md`（未修改，`dsha-file-dirty` 不存在）；
3. 待 `USER.md` 保存返回后，界面在 `shared/MEMORY.md` 上出现 `[data-testid="dsha-file-dirty"]`（`未保存`）。

## 根因（读码确认）

`cabinet-panel.ts:211` 异步保存 `.then(() => setSavedText(fileText))` 缺少对 `fileKey` 与当前活动 `fileKey` 一致性的校验。

## 复现

1. 打开「幕僚与档案 → 档案与冲突」，修改 `USER.md` 并触发保存（使 `POST api/cabinet.file` 尚未返回）。
2. 立刻切换到 `shared/MEMORY.md` 并确认丢弃提示，此时 `shared/MEMORY.md` 处于干净状态。
3. 待 `USER.md` 保存请求 resolve，观察界面错误出现「未保存」标记。

## 修复方案（候选，未选定）

- **方案 A（捕获保存时 `keyAtSave`/`textAtSave` 并在回调校验 `fileKeyRef.current === keyAtSave`）**：
  - 仅当仍在同一文件视图内时才更新 `savedText`（以及提示 notice）。
  - **代价**：2 行改动，无副作用。
- **方案 B（保存进行中禁用 `<select data-testid="dsha-file-select">` 切换）**：
  - **代价**：能避免并发状态闪烁，但仍建议叠加方案 A 防止异步回调跨文件串写。

## 修好定义

1. 保存 A 尚未返回期间切换至 B，A 返回后不污染 B 的 `savedText` 或错点亮「未保存」徽标；
2. 留在原文件完成保存仍正常熄灭脏态指示。

## 验收证据

- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts): 保存回调比对 `fileKeyRef.current === saveKey` 再写入 `savedText`。
- [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts): 新增 BUG-200 保存期间切文件回归测试。
