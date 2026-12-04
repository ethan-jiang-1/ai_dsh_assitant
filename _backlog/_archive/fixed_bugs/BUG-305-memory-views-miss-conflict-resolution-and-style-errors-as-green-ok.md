---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-305：`CabinetMemoryView` 与 `MemoryHubPanel` 仅盯 `conflicts.length` 导致外部裁决后正文不刷新，且前者错误提示一律绿底渲染

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（在底部浮条或其它面裁决记忆冲突时 `conflicts` 数组长度不变、仅 `status` 翻为已决，导致记忆页面不重新拉取磁盘文件；且出错横幅错挂 `dsha-cab-notice ok`）｜发现：2026-12-04（源码深度审计（`session-views.ts`、`memory-hub-panel.ts`））｜状态：排查中

## 现象与现场证据

1. [session-views.ts](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L179) 与 [memory-hub-panel.ts](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L32) 的 `useEffect` 依赖均为 `state.conflicts.length`，而 `/api/cabinet.conflict` 裁决后只改状态不删数组元素。
2. [session-views.ts](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L184,L203) 错误回写 `notice` 后硬编码以 `className: 'dsha-cab-notice ok'` 渲染。

## 根因（读码确认）

- `BUG-171` 仅修补了 `memoryProposals` 状态签名，遗漏 `conflicts` 状态签名及 `CabinetMemoryView` 的提示色调区分。

## 复现

1. 打开「记忆与成果」或「TA 记得的」，在底部 Dock 点「采纳」解决一条针对 `USER.md` 的冲突：记忆面板中 `USER.md` 仍显示旧规则。
2. 在「TA 记得的」内触发任意失败报错，横幅呈现绿色成功态。

## 修复方案（候选，未选定）

- **方案 A**：同步跟踪待决冲突摘要签名（如待决冲突 ID 串）触发 `loadFilesMap`，并将 `CabinetMemoryView` 的 `notice` 改为 `{ text, tone: 'ok' | 'err' }` 绑定样式类。
- **方案 B**：复用类似 `MemoryHubPanel` 的 `run()` 与 `Toast` 错误反馈消除内联硬编码 `ok` 样式（代价：微调 `CabinetMemoryView` 测试断言）。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
