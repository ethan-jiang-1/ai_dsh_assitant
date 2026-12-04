---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-363：输入栏「快答/深想」切换器在无推理模型上可点报错，且原生思考深度变更不同步回 UI 状态

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `createComposerControls` 在主理人/专事会话下无条件渲染并启用「快答 / 深想」分段开关，完全不检查当前所选模型是否提供多个 `reasoning.efforts`。在不支持切换推理深度的模型（仅 1 档或无 `reasoning.efforts`）上点击「深想」，先乐观切换到深想态再因 `syncDepthToNative` 返回 `{ ok: false }` 弹警告并回退。
2. 当 `syncDepthToNative` 因上下文未就绪返回 `{ ok: false, high: undefined }` 时，第 37 行直接写成 `depthMode: sync.high === true ? 'deep' : 'quick'`，强制把 `depthMode` 写回 `'quick'`；此外若用户直接通过 DSH 原生右侧模型深度选择器切换推理档位，该组件从不订阅 `modelDirectories` 变更，底栏「快答/深想」指示灯与实际模型档位长期脱节。

## 复现线索

1. 源码位置：[composer-controls.ts](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L20-L69)。

## 修复方案（候选，未选定）

- 订阅当前会话的 `modelDirectories.directoryFor(activeSid).store`，无多档推理支持时禁用或隐去切换器（附明确 tooltip），并与原生 `reasoningEffort` 保持双向同步；失败时保留上次真实状态而非盲写 `'quick'`。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
