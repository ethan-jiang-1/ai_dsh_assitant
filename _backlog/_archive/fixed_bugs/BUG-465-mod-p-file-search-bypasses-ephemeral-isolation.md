---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-465：DSH 0.2.2 全局文件搜索快捷键 `Alt+⌘P` / `⌘P` 绕过临时对话隔离，直接打开工作台文件树

> 严重级别：P1（安全与会话隔离绕过：`BUG-463` 已明确从临时对话右栏引导页移除「浏览工作区原始文件」以隔离工作台机密交付，但 DSH 0.2.2 新增的 `ui-sidebar-files` 快捷键 `Alt+⌘P`（Web）/ `⌘P`（Desktop）未受护栏拦截，一键直开工作台 `deliverables/` 与 `inbox/` 完整文件树）｜发现：2026-12-07（DSH 0.2.2 升级 QA 工具后实机 Chrome CDP 与 `vendor/dsh` 快捷键审计）｜状态：修复就绪

## 现象与现场证据

- 读码 `vendor/dsh/packages/client/ui-sidebar-files/src/client/index.ts:131-138`：DSH 0.2.2 新注册 `KeyP`（Desktop `Mod+P`、Web `Alt+Mod+P`）快捷键，直接打开右侧边栏 `files` 标签并聚焦全工作区搜索。
- 实机 Chrome CDP（`probe-b7.mjs` `B7-2-ALT-CMD-P`）派发 `Alt+Meta+P` 后右侧栏立即展开 648px 显示 `文件 / deliverables / inbox / README.md`。
- [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) `onKeyDown` 仅拦截 `KeyK/N/O/G/F/A`，对 DSH 0.2.2 新增的 `KeyP` 完全放行。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 快捷键捕获层未同步覆盖 DSH 0.2.2 `ui-sidebar-files` 新注册的 `KeyP`（`Alt+Mod+P` / `Mod+P`）在临时对话（`isEphemeral`）下的隔离约束。

## 复现

1. 进入任意非席位/非专事/非分话题的临时对话（`isEphemeral === true`）。
2. 在 Web 按 `Alt+⌘P`（或 Desktop 按 `⌘P`）。
3. 观察右侧边栏绕过 `BUG-463` 隔离直接打开工作区「文件」树并暴露 `deliverables/` 目录。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) `onKeyDown` 中增加 `(isAlt || isBare) && e.code === 'KeyP'` 检查：当当前无打开面板且活动会话经 `scopeSessionContext(st, sid).isEphemeral` 判为临时对话（且 `store.getSnapshot().ready === true`）时，拦截事件并弹出中英双语提示 Toast，引导用户切回私人主理人或具体事项；在主理人、事项与专席会话内正常放行 DSH 0.2.2 文件搜索。

## 修好定义

1. 临时对话下按 Web `Alt+⌘P`（及 Desktop `⌘P`）被捕获阻断，弹出隔离提示 Toast，不打开右栏文件树。
2. 主理人主场、专事与专席会话按 `Alt+⌘P` / `⌘P` 不受影响，继续正常使用 DSH 0.2.2 文件搜索。
3. 新增单测（先红后绿）+ `pnpm check` 全绿。

## 验收证据

- [`tests/client/action-board-and-native-ux.spec.ts`](../../../tests/client/action-board-and-native-ux.spec.ts)：新增 `BUG-465` 回归，验证临时对话下 Web `Alt+⌘P` 与 Desktop `⌘P` 均被捕获拦截（`defaultPrevented === true`），而主理人客厅会话放行（`defaultPrevented === false`）。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
