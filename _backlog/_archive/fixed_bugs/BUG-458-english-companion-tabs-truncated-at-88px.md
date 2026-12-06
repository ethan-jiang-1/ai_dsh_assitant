---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-458：英文界面下会话顶栏 2 个主伴随页签（`Progress & Files`、`Memory & Rules`）在 `1440×900` 宽屏仍被 88px 上限恒定截断

> 严重级别：P1（英文模式下 3 个一级会话视图页签中有 2 个在任何桌面分辨率下都永久显示省略号 `Progress & ...` / `Memory & R...`，用户无法完整辨识页签语义）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome `1440×900` 截图与 DOM 测量）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试、真实 Chrome 英文 `1440×900` CDP 复测、`pnpm check` 与 `pnpm check:ui` 全绿 ｜ 去向：none

## 现象与现场证据

- 在 `1440×900` 宽屏切换至 `English` 并打开有对话记录的专事或主理人会话，顶栏页签栏右侧有超过 800px 空白，但实测：
  - `Progress & Files`：`spanScrollW = 100 > spanClientW = 88`（`spanMaxW = "88px"`），视觉显示 `Progress & ...`；
  - `Memory & Rules`：`spanScrollW = 101 > spanClientW = 88`（`spanMaxW = "88px"`），视觉显示 `Memory & R...`。

## 根因（读码确认）

- DSH `0.2.2` 的 `vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationRoot.module.css` 第 314 行对全部会话视图页签文字施加硬上限：`.tabLabel { display: block; max-width: 88px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }`。
- [`packages/dsh-smart-assistant/src/client/session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts) 第 238、240 行注册的中文页签（`进展与成果`、`TA 记得的`）宽约 70px 可完整显示，而英文页签（`Progress & Files`、`Memory & Rules`）宽约 100px，超过 88px 后在所有宽度下恒定被省略号截断。

## 复现

1. 切换语言为 `English`（或任意回退英文的 0.2.2 语言）。
2. 在 `1440×900` 桌面端打开任一已发过消息的主理人或专事会话。
3. 观察顶栏视图页签：`Progress & ...` 与 `Memory & R...` 被截断。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 使用公开结构选择器放宽页签文字最大宽度（特异性 `(0, 3, 2)` 高于 `.tabLabel` 的 `(0, 1, 0)`，零 `!important`、零 `[class*=]`）：
  `header[data-window-drag] [data-conversation-tabs] [role="tab"] > span { max-width: 148px; }`
- 窄屏（`@media (max-width: 680px)`）保持合理收口，避免挤占水平空间。

## 修好定义

1. 在 `1440×900`、`1280×800`、`1024×768` 英文界面下，`Chat`、`Progress & Files`、`Memory & Rules` 三个页签全部无截断（`scrollWidth <= clientWidth + 1`）。
2. 中文界面及窄屏布局无回归，Gate 7b（零 `!important`、零 `[class*=]`）全绿。
3. 真实 Chrome 英文复测与截图验证通过。

## 验收证据

- [`tests/client/companion-and-provenance.spec.ts`](../../../tests/client/companion-and-provenance.spec.ts) 校验 `header[data-window-drag] [data-conversation-tabs] [role="tab"] > span` 放宽规则与零 `!important`/`[class*=]`（通过）。
- 实机 Chrome `1440×900` 英文复测：`Chat`（29/29）、`Progress & Files`（100/100）、`Memory & Rules`（101/101），全部 `clipped: false`。
- `pnpm check`（516/516 单测、17/17 门禁零警告）与 `pnpm check:ui` 全绿。
