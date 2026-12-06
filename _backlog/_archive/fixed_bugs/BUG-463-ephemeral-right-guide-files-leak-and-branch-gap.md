---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-463：右栏「临时对话」引导页自相矛盾地暴露「浏览工作区原始文件」直通 `desk/` 与 `deliverables/`（且分割线 CSS 变量失效），且中断回复仍泄漏分支按钮

> 严重级别：P1（临时对话隔离自相矛盾 + 中断回复分叉隔离漏洞：右栏「临时对话」卡片口头声明「不读取工作台机密交付」，下方却提供「浏览工作区原始文件」按钮一键打开 OS 绝对路径及 `deliverables/`、`inbox/` 目录树；且分割线引用不存在的 `--dsw-alias-border-subtle` 变量失效；此外中断/停止的助手回复因省略 `assistant-actions` 槽位，绕过 BUG-456 隐藏规则重新露出分支按钮）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP 第二轮探索测试与源码审计）｜状态：已修 ｜ 审查：agent — 根因证据、分层回归测试、真实 Chrome 右栏分割线与离线专席分支隐藏复测、`pnpm check` 与 `pnpm check:ui` 全绿 ｜ 去向：none

## 现象与现场证据

- 在临时对话中展开右侧边栏：
  1. 引导页同时渲染「当前会话不读取工作台机密交付；如需查阅正式成果，请切换回『私人主理人』或具体事项。」与「浏览工作区原始文件」按钮（`dsha-guide-open-files`）；
  2. 点击「浏览工作区原始文件」后，右栏直接展开原生 `ui-sidebar-files` 文件树，显示宿主机绝对路径 `.../cabinet/desk` 及全部 `deliverables`、`inbox`、`README.md`；
  3. 实测 `.dsha-right-guide-foot` 计算样式为 `borderTopStyle: "none", borderTopWidth: "0px"`，`--dsw-alias-border-subtle` 在 DSH 0.2.2 主题中未定义；
  4. 读 `vendor/dsh/packages/client/ui-chat/src/client/chat/TurnTailNodeView.tsx:53-56` 与 `MessageIconActions.tsx:58-81` 确认：中断停跑的回复无 `messageId` 时不渲染 `[data-slot="conversation.chat.assistant-actions"]`，令原 `+ button` 选择器失效而露出分支按钮（且关闭 `ui-message-feedback` 后专席同样可能不含该槽位内容）。

## 根因（读码确认）

1. [`packages/dsh-smart-assistant/src/client/reader-tab.ts`](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts) 第 215–220 行在 `isEphemeral` 分支仍渲染了 `filesBtn`。
2. [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 2625 行引用了 DSH 0.2.2 中不存在的 `--dsw-alias-border-subtle`（合法边框变量为 `--dsw-alias-border-l3`）。
3. [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 2585 行依赖 `+ button` 紧邻 `[data-slot="conversation.chat.assistant-actions"]`，未覆盖槽位缺失的场合。

## 复现

1. 进入任一临时对话，展开右侧边栏 → 观察引导卡下方仍出现「浏览工作区原始文件」，点击即露出 `desk/` 绝对路径与 `deliverables/` 目录树；同时底部分割线不显示。
2. 观察中断回复或无 `assistant-actions` 槽位的回复尾行 → 第二个直接 `<button>` 子元素（分支按钮）未被隐藏。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/reader-tab.ts`](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts) 的 `isEphemeral` 分支移除 `filesBtn`，改为提供「← 回到私人主理人」按钮（合法主理人/专事/专席会话继续保留 `filesBtn`）。
- 在 [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 将 `--dsw-alias-border-subtle` 修正为 `--dsw-alias-border-l3`；将分支按钮隐藏选择器加固为 `[data-turn-tail] [data-clock="end"] > button ~ button { display:none; }`（`MessageIconActions` 直接 `<button>` 子元素仅有第 1 个复制按钮与第 2 个分支按钮，无视 `assistant-actions` 槽位是否存在、零 `!important`、零 `[class*=]`）。

## 修好定义

1. 临时对话右栏引导页不再出现「浏览工作区原始文件」按钮，提供回主理人入口；常规主理人/专事/专席右栏分割线清晰渲染（`borderTopWidth: "1px"`）且 `dsha-guide-open-files` 正常工作。
2. 无论回复是否含 `assistant-actions` 槽位（含中断回复与离线专席关闭反馈后），`[data-turn-tail] [data-clock="end"]` 仅保留复制按钮，分支按钮 100% 隐藏。
3. 单元回归 + 真实 Chrome 实机复测全绿。

## 验收证据

- [`tests/client/companion-and-provenance.spec.ts`](../../../tests/client/companion-and-provenance.spec.ts) 新增 `BUG-463` 回归：验证临时对话右栏引导页不渲染 `dsha-guide-open-files` 而提供 `dsha-guide-back-primary`，校验 `--dsw-alias-border-l3` 替代 `--dsw-alias-border-subtle` 以及 `[data-turn-tail] [data-clock="end"] > button ~ button` 选择器（通过）。
- 实机 Chrome CDP 复测：右栏底部分割线 `borderTopStyle: "solid", borderTopWidth: "1px"`；关闭反馈后的离线财务席无 `assistant-actions` 按钮内容时，分支按钮仍 `visible: false`。
- `pnpm check`（517/517 单测、17/17 门禁零警告）与 `pnpm check:ui` 全绿。
