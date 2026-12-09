---
status: 已修
severity: P0
opened: 2026-12-07
---

# BUG-460：会话顶栏标题右键 / `Shift+F10` 弹出 DSH 0.2.2 统一 `session` 上下文菜单，直接绕过席位与专事保护

> 严重级别：P0（隔离与锁死破口：右键会话顶栏标题弹出的原生菜单提供 `置顶会话 / 重命名 / 分叉会话 / 复制 Session ID / 归档会话`；实测点「归档会话」直接把受保护的「私人主理人」归档致画布塌陷为不可输入的「选择工作区」死锁，点「分叉会话」将离线机密席「财务与数据官」直接分叉为主理人侧「分话题」；用户已明确授权本轮直接修复）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP 第二轮探索测试与截图实证）｜状态：已修 ｜ 审查：agent — 根因证据、分层回归测试、真实 Chrome 专席与主理人右键复测、`pnpm check` 与 `pnpm check:ui` 全绿 ｜ 去向：none

## 现象与现场证据

- 在隔离脏态实例中打开「财务与数据官」（离线机密席）或「私人主理人」有消息记录的会话，右键点击会话顶栏标题：
  1. 弹出完整原生 `session` 上下文菜单：`置顶会话`、`重命名 ⌥ ⌘ G`、`分叉会话 ⇧ ⌘ F`、`复制 Session ID`、`开启新篇章（轮转会话并迁日程）`、`归档会话 ⌥ ⌘ A`；
  2. 在「财务与数据官」点击「分叉会话」：系统直接分叉出 `财务与数据官 (1)` 并将其错误归入左侧主理人「分话题（1）」分组；
  3. 在「私人主理人」点击「归档会话」：弹出 `会话已归档，可撤销或筛选已归档会话`，主画布彻底塌陷为 `选择工作区 / 选择一个工作区开始` 死锁空态。

## 根因（读码确认）

- DSH `0.2.2` 在 `vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationSession.tsx:180` 为顶栏面包屑挂了统一右键触发器 `getTriggerProps({ kind: 'session', value: { sessionId, displayTitle } })`（触发器实现见 `vendor/dsh/packages/client/ui-context-menu/src/client/trigger.ts:17-39`）。
- `vendor/dsh/packages/client/ui-workspace/src/client/session-actions/context-menus.tsx:39-68` 向 `target: 'session'` 注册了原生 `pin / rename / fork / id / archive` 动作，直接调用 `actions.archiveSession` 与 `actions.forkSession`，完全绕过 [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 的快捷键护栏与幕僚台专事结案协调器。

## 复现

1. 打开任一已有消息的「私人主理人」或「财务与数据官」会话。
2. 右键点击顶部标题文字（或聚焦后按 `Shift+F10` / `ContextMenu` 键）。
3. 点击菜单中的「归档会话」（归档主理人锁死）或「分叉会话」（分叉离线机密席成客厅分话题）。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 注册窗口捕获阶段 `contextmenu` 与 `keydown`（`ContextMenu` / `Shift+F10`）护栏：当事件目标位于会话顶栏 `header[data-window-drag]` 内时阻断默认上下文菜单（`preventDefault` + `stopPropagation`，`trigger.ts:18` 原生遵循 `event.defaultPrevented`），不影响对话正文区的正常右键复制与检查；专事归档继续走顶栏显式「✓ 办完归档」按钮，席位轮转继续走「我的幕僚 → 开启新篇章」。

## 修好定义

1. 在主理人、专事与 1v1 专席对话中，右键点击顶栏标题或聚焦顶栏按 `Shift+F10` / `ContextMenu` 均不再弹出原生 `session` 上下文菜单，无法借此归档受保护席位、绕过专事结案或分叉机密席位。
2. 对话正文与链接的右键操作不受任何影响。
3. `tests/client/` 单元回归测试 + 真实 Chrome 右键/`Shift+F10` 复测全绿。

## 验收证据

- [`tests/client/action-board-and-native-ux.spec.ts`](../../../tests/client/action-board-and-native-ux.spec.ts) 新增 `BUG-460` 回归测试：验证 `header[data-window-drag]` 内 `contextmenu` / `Shift+F10` / `ContextMenu` 键被拦截，正文 `contextmenu` 放行（通过）。
- 实机 Chrome CDP 在「财务与数据官」与「私人主理人」顶栏标题右键复测：`menuCount === 0`，无法绕过保护归档或分叉。
- `pnpm check`（517/517 单测、17/17 门禁零警告）与 `pnpm check:ui` 全绿。
