---
status: 已修
severity: P1
opened: 2026-11-28
---

# BUG-075：工作台「选择目录」取消/Web 返回 null 未降级目录浏览器，且校验提示条缺乏语义分级与矛盾并存

> 严重级别：P1（重要）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check` 与无头 Chrome CDP 实机走查（`fix-02` / `fix-03` / `fix-04` / `fix-12`）｜去向：none（既定交互对齐）
> 可关闭：是

## 症状

1. 实机走查 `03-desk-pick-dir.png` 显示：在「幕僚与档案 → 席位与工作台」点击 `选择目录`（`dsha-desk-pick`）时，浏览器内未弹出目录浏览器（`dsha-dir-browser`）；同时编辑表单里的 `选目录` 存在相同问题。
2. 实机走查 `14-desk-soft-warn.png` 显示：校验含 `AGENTS.md` 与 `.git` 的目录时，顶部显示 `路径校验通过。 ×`，底部同时显示 `所选目录含 AGENTS.md...` 警告，两句语义矛盾；且硬拒（`~/.ssh`、`206 行`）、软警告、通过全部共用同一种橙色 `.dsha-cab-warn` 样式；工作台搬家成功后亦无 6 步原子轮转反馈。

## 根因（已确认）

1. DSH `ctx.uiWorkspace.pickDirectory()` 契约返回 `Promise<string | null>`（`vendor/dsh/packages/client/ui-workspace/src/client/navigation.ts:391`），取消或无有效路径时 **resolve `null`** 而非 reject；[cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L68-L75) 的 `pickDir` 仅在 rejection 分支才调用 `listDirectory()`，且无独立「浏览目录」按钮。
2. [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L99-L112) 将 `notice`（纯字符串）与 `deskWarn` 拆开渲染，且 [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L12) 仅提供 `.dsha-cab-warn` 一种提示样式。

## 复现

1. 在已启动的 dev Web 页面点击 `选择目录` 并取消原生选择器（或无原生选择器返回 `null`）→ 页面无目录浏览器展开。
2. 在工作台路径框输入含 `.git` 与 `AGENTS.md` 的非插件源码目录并点击 `校验` → 顶部出现 `路径校验通过。`，下方同时出现 `所选目录含 AGENTS.md...`。

## 修复关联

- `packages/dsh-smart-assistant/src/client/cabinet-panel.ts`
- `packages/dsh-smart-assistant/src/client/chrome/theme.ts`
- `tests/client/cabinet-ui-slots.spec.ts`

## 修好定义

1. `pickDir` 在 `pickDirectory()` resolve 空值/`null`（静默试探）或 reject 时按能力安全降级 `listDirectory()` 展开 `dsha-dir-browser`（本机仅 `"native"` 能力时不刷出 `DirectoryBrowseError`）。
2. `notice` 升级为带 `tone`（`ok` 绿 / `warn` 橙 / `err` 红）的语义横幅；校验含警告目录时仅展示一条橙色警告横幅，不再同时宣称「路径校验通过」。
3. 搬家成功时渲染 6 步原子轮转进度胶囊并保持停留在「幕僚与档案」面板。

## 验收证据

- 单元测试：[tests/client/cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证 `pickDirectory` 返回 `null` 降级、`warn`/`err` 分级与警告去重；
- 实机 CDP 截图：`fix-02-desk-ok.png`（绿）、`fix-03-desk-warn.png`（橙且无「通过」）、`fix-04-desk-err.png`（红）、`fix-12-relocate-6steps.png`（6 步绿色进度胶囊）。
