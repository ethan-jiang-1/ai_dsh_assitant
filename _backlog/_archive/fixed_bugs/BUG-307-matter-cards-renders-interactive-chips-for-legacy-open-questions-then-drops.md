---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-307：`CabinetMatterCard` 对 `legacy` 态（`state === 'open'`）原生提问渲染芯片并允许点击「确认决定」，提交后却丢弃用户选择直接跳走

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（由于 `cordis.patch.yml` 以默认 `legacy` 模式挂载提问工具，客厅卡可点选芯片再点确认，实则后端返 `false` 直接跳转专项且不保留刚才的点击选择）｜发现：2026-12-04（源码深度审计（`matter-cards.ts`、`cordis.patch.yml` + 上游 `user-questions/src/index.ts`））｜状态：排查中

## 现象与现场证据

1. [cordis.patch.yml](../../../packages/dsh-smart-assistant/cordis.patch.yml#L80) 挂载 `@deepseek-ai/dsh-tool-ask-user` 未启 `timed` 模式，活跃问题为 `state === 'open'`；上游 [user-questions/src/index.ts](../../../vendor/dsh/packages/interaction/user-questions/src/index.ts#L165-L168) 对 `state !== 'continued'` 固定返回 `false` 拒绝远程提交。
2. [matter-cards.ts](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L103-L126) 对 `state === 'open'` 照常渲染交互选项与「确认决定」按钮，用户在点选之后才触发跳转把选择全部丢弃（且无选项自由文本空框也可直接点确认发空数组）。

## 根因（读码确认）

- UI 渲染能力超出上游 `legacy` 模式下 `remote.userQuestions.answer` 实际协议边界。

## 复现

1. 在专项触发原生 `ask_user_question` 后回到客厅查看 `CabinetMatterCard`。
2. 切换选项芯片并点「确认决定」：页面直接跳转进专项，刚才在客厅改选的答案完全失效。

## 修复方案（候选，未选定）

- **方案 A**：当 `firstNativeQ.state !== 'continued'` 时只作只读问题预览并直接提供「前往专项作答 →」按钮（不误导性开放芯片点击与假提交）；或配置支持 `timed` 续期回答的契约；同时自由文本空输入禁用「确认决定」。
- **方案 B**：若跳转 `targetSid` 时能预填/透传答案再进专项（代价：需耦合原生 `ui-user-questions` 内部输入状态，不推荐）。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
