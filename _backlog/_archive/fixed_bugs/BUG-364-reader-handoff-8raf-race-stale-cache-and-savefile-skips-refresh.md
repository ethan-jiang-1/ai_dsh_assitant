---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-364：`openDeliverableInReader` 8 帧超时会错开到旧会话或漏开，且 `store.saveFile` 绕过变更锁导致状态陈旧

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `openDeliverableInReader`（第 26–33 行）在跨会话打开交付阅读器时，仅用 `requestAnimationFrame` 轮询最多 8 次（约 133 ms）等待 `sr.mounted.getSnapshot() === sessionId`。当冷启动或大历史会话加载超过 133 ms 时，`attempts >= 8` 到期会直接把阅读器 tab 打开在**上一个旧会话**的右侧栏中，造成内容张冠李戴。
2. `reader-tab.ts` 第 13 行用模块级 `rememberedTargets` Map 按 `sessionId:tab.id` 缓存目标目录，即便该交付目录在磁盘已被删除或关闭后通过无参路由切回，仍不断重新加载陈旧目录。
3. `CabinetClientStore.saveFile`（`api.ts:120`）既不使用 `trackMutation(...)` 防止并发 `refresh()` 覆盖，也不在保存成功后触发 `refresh(true)`，手动保存 `USER.md`/`shared/MEMORY.md` 后侧栏冲突、记忆提案与应用状态继续展示旧快照。

## 复现线索

1. 源码位置：[reader-tab.ts](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts#L13-L59) 与 [api.ts](../../../packages/dsh-smart-assistant/src/client/api.ts#L120)。

## 修复方案（候选，未选定）

- `openDeliverableInReader` 订阅 `sr.mounted`（配合合理超时与 session 校验）等到目标 `sessionId` 真正挂载后再打开 tab，而不是硬卡 8 帧。
- 关闭 tab 时清理 `rememberedTargets`；为 `store.saveFile` 套用 `trackMutation` 并在保存后刷新关键状态。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
