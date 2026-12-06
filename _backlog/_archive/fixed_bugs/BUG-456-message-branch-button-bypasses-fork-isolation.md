---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-456：回复工具条「在新对话中分支」按钮绕过分叉禁令，直接破坏专事与席位隔离

> 严重级别：P1（幕僚台在 `brand-and-home.ts` 明确禁止会话分叉以维护专事与席位隔离，但每条助手回复下方仍直接暴露原生「在新对话中分支」图标按钮；在专事内点击后立即分叉出脱离专事状态机的伪分话题，丢失专事暖纸画布与结案归档入口并混入客厅全局冲突/记忆确认条）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP 探索测试与截图审计）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试、真实 Chrome 中英文 CDP 复测、`pnpm check` 与 `pnpm check:ui` 全绿 ｜ 去向：none

## 现象与现场证据

- 在实时 Chrome 中打开已回复的真实专事「定价策略核验专事」，助手回复操作行呈现：`[复制] [好的回答] [有问题的回答] [记住这条] [在新对话中分支]`。
- 点击「在新对话中分支」按钮后实测（磁盘 + 截图证据）：
  1. 盘上新建了分叉会话（`sessions: 2 → 3`），标题变为 `定价策略核验专事 (1)`；
  2. 该会话被错误归类为左侧「分话题」，脱离 `matters.json` 生命周期；
  3. 界面丢失 `data-dsha-surface="matter"` 暖纸画布与顶栏「✓ 办完归档」按钮，同时把客厅全局的记忆冲突/记忆提案 Dock 条直接混入该分叉会话底部。

## 根因（读码确认）

- `vendor/dsh/packages/client/ui-chat/src/client/chat/TurnTailNodeView.tsx` 第 32、70 行在 `useAccess('session/fork')` 为真时渲染 `MessageIconActions` 的 `onBranch` 按钮（紧邻 `[data-slot="conversation.chat.assistant-actions"]` 之后）。
- [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 第 115 行仅拦截了键盘快捷键 `Shift+⌘F` / `Alt+⌘F`，未在 UI 层隐藏助手回复行内的原生分支图标按钮。

## 复现

1. 打开任一已有助手回复的专事（或主理人/专席对话）。
2. 在助手回复下方的工具条中点击「记住这条」右侧的分支图标（`aria-label="在新对话中分支"` / `"Branch into a new conversation"`）。
3. 观察系统直接分叉出脱离原专事的 `(1)` 新会话并切换进入。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 使用不依赖语言文案与宿主 CSS 模块哈希的公开结构选择器，在所有 8 国语言下隐藏该分支按钮：
  `[data-turn-tail] [data-clock="end"] > [data-slot="conversation.chat.assistant-actions"] + button { display:none; }`
- 保留复制、反馈（赞/踩）与「记住这条」全部原生与插件动作不受影响。

## 修好定义

1. 在主理人、专事与 1v1 专席对话的助手回复工具条中，「在新对话中分支」按钮在全部语言下均不可见、不可点击；复制、反馈与「记住这条」均正常可用。
2. `tests/client/` 与真实 Chrome 复测（中文与英文）均确认 `[data-turn-tail]` 内不再存在可见分支按钮，且 Gate 7b（零 `!important`、零 `[class*=]`）全绿。

## 验收证据

- [`tests/client/companion-and-provenance.spec.ts`](../../../tests/client/companion-and-provenance.spec.ts) 新增 `BUG-456` 隐藏选择器与零 `!important`/`[class*=]` 断言（通过）。
- 实机 Chrome CDP 在中文与英文专事下复测：分支按钮 `visible: false`（`visibleBranchCount: 0`），复制、反馈与「记住这条」均保持可见可用。
- `pnpm check`（516/516 单测、17/17 门禁零警告）与 `pnpm check:ui` 全绿。
