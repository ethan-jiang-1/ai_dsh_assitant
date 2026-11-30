---
status: 已修
severity: P2
opened: 2026-11-30
---

# BUG-105：面向模型的内部协议文本以 inject 行进入用户会话流（`cabinet-dispatch-result` / `cabinet-memory-notice`）

> 严重级别：P2（次要）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — kind 改可读中文（系统通知/派单回传）并断言更新；正文/summary 中文化；回归断言不含 [Instructions: 与 Write budget notice: ｜ 去向：none

## 症状

用户在自己的对话界面里会看到两类"不是给人看"的内容：

1. **英文写盘额度通知**（`cabinet-memory-notice`）：

```
Write budget notice: 4/5 automatic persistent file writes used in this turn. Keep remaining edits tightly scoped.
```

2. **派单回传协议文本**（`cabinet-dispatch-result`），其中包含给模型的指令：

```
[CABINET_DISPATCH_RESULT]
[dsp-36605c2d-64d] 调研与情报官 在处理「AI公司收购打法与尽调框架」时暂停…
[Instructions: Summarize the completed or pending specialist result(s) clearly and naturally in Chinese for the Principal.
Do NOT call cabinet_ask again in response to this notice unless the Principal explicitly requests another follow-up.]
```

在 vendor 的渲染投影里，未知 `source.kind` 会渲染成 role=`inject`、label=**原始 kind 字符串**（`vendor/dsh/packages/client/ui-chat/src/client/conversation-nodes/event-projection.ts:65-81`），于是用户看到的是 `cabinet-dispatch-result` 这样的内部标识再跟一坨英文指令。

## 现场证据（2026-11-29，profile `dev`）

- 「AI 公司收购」专事 `5224ed7b-…` 的会话日志里，17:22:55 与 17:23:04 各有一次 `user/message`，`source.kind = "cabinet-memory-notice"`，正文即上面那条英文额度通知。
- 同会话 17:21:24、17:21:30、17:21:52 三次 `user/message`，`source.kind = "cabinet-dispatch-result"`，正文含 `[Instructions: …]` 段。
- 渲染侧：`event-projection.ts` 的默认分支 `return { role: 'inject', label: kind }`，label 直接是原始 kind。

## 根因（已确认）

- 额度通知以用户消息注入：`packages/dsh-smart-assistant/src/host/ifc-hooks.ts:422-432`（`createUserMessage({ … source: { kind: 'cabinet-memory-notice', form: 'notice', … } })`）。
- 派单回传同样以用户消息注入：`packages/dsh-smart-assistant/src/host/roster-bridge.ts:663-668`（`source: { kind: 'cabinet-dispatch-result' }`），正文拼接了面向模型的 `[Instructions: …]`。
- 两者都走 `contextForm`/`contextProducer` 的默认分支，没有注册可读的中文标签，也没有做“只给模型看”的分流。

## 复现

1. 触发一次写盘额度警告（连续写 4 个文件）或一次专席回传。
2. 在该会话的 UI 里查看：出现一枚 inject 行，标签是原始 kind。
3. 断言（正确行为）：要么折叠成中文系统提示（「写盘额度 4/5」），要么完全不进用户可见流。

## 修复关联

- `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:419-440`
- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:655-670`（派单结算消息）
- `packages/dsh-smart-assistant/src/client/`（若要自定义 inject 行展示）
- 上游渲染契约：`vendor/dsh/packages/client/ui-chat/src/client/conversation-nodes/event-projection.ts:65-81`（只读）

## 修好定义

1. 面向模型的 English 指令不得出现在用户可见行内；若必须保留，走只对模型可见的通道或被客户端折叠。
2. inject 行标签使用可读中文（`系统通知` / `派单回传`），不出现 `cabinet-*` 原始 kind。
3. 额度提示中文化并与“写盘额度”可视化一致（若已有角标则复用，不重复刷屏）。
4. 回归：跑一次带额度警告的派单，用户流里不出现 `[Instructions:` 与 `Write budget notice:` 字样。

**修法拍板（2026-11-30，owner 裁决）**：标签经 vendor 契约核实为「label = `source.kind` 原样渲染，无覆盖槽位」（`event-projection.ts` 默认分支），接管 `conversation.chat.node` 的 `context` 键渲染需重实现 vendor 六种 form 展示，漂移风险大——不取。本仓两个自有 kind 改为可读中文：`cabinet-memory-notice` → `系统通知`、`cabinet-dispatch-result` → `派单回传`（消费点全在本仓：`TURN_INITIATING_SOURCES`、`brain-hooks` 的 `ContextFormed` 注册表、`ifc-hooks`；`docs/contracts/data-model.md` §四同步更新）；正文与 `summary` 中文化，英文 `[Instructions: …]` 块替换为中文转述句。旧日志中的旧 kind 照常按 vendor 默认分支原样显示，不受影响。

## 修复记录

已修（同上 commit）：两个自有 kind 改可读中文并经 `cabinet-core/roster/sources.ts` 常量统一出口（data-model §四 同步）；额度通知中文化（`写盘额度 n/5`）、`[Instructions: …]` 英文块替换为中文转述句；brain-hooks 注入点随常量改名。回归：宿主 spec 断言通知 source.kind=系统通知/派单回传、正文无英文协议串。
