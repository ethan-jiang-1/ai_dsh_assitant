---
status: 已修
severity: P1
opened: 2026-11-28
---

# BUG-081：Lite-IFC 审批审计流水仅记录发起询问（asked），缺失高管最终「允许一次 / 拒绝」裁决记录

> 严重级别：P1（重要）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check`（69 tests / 17 gates）与无头 Chrome CDP 审计色标走查｜去向：none（既定审计契约补齐）
> 可关闭：是

## 症状

在 `首席幕僚`（`confidential`）通过 `cabinet_ask` 向 `调研与情报官`（`cabinet-external`）跨密级派活时：
- 页面正常弹出 Lite-IFC 单次审批卡（仅「拒绝 / 允许一次」），高管点击「允许一次」后任务正常放行并完成（`runtime/tmp/v2-proto-e2e/shots2/06-lite-ifc-approval.png`、`06b-lite-ifc-after-allow.png`）；
- 打开「幕僚与档案 → 审计流水」（`08-audit-tab.png`、`report-llm.json`），表格中仅见发起时刻的 `ifc-transfer/asked` 一行，**没有对应的 `allowed-once` 或 `denied` 最终裁决流水**，事后无法从审计流水分辨某次跨密级外发最终是被放行还是被拦截。

## 根因（已确认）

[ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 仅在 `tools/pre-execute` 返回 `{ kind: 'ask', ... }` 时追加 `outcome: 'asked'` 审计记录（而 `allowed-once` 此前仅在 `WriteApprover` 的 `approval/request` 自动放行分支里记录）；宿主钩子未关联追踪 `approval/asked` 与 `approval/decided` 会话事件以落盘高管对 `cabinet_ask` / 写预算提示的最终裁决。

## 复现

1. 在 `chief` 会话触发向 `research` 的 `cabinet_ask`，在审批卡点击「允许一次」（或「拒绝」）。
2. 进入「幕僚与档案 → 审计流水」查看，仅有 `ifc-transfer/asked`，无对应裁决结果行。

## 修复关联

- [ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts)（在 `tools/pre-execute` 登记 `callId` 级待审上下文，通过 `session/event` 的 `approval/asked` 绑定 `approvalId`，于 `approval/decided` 追加携带 `outcome: 'allowed-once' | 'denied'`、`seatId`、`sessionId`、`toolName` 与 `payloadHash` 的裁决审计记录，并在 `tools/result` / `agent/disposed` 清理状态）
- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)（确认 `auditTone` 将 `allowed-once` 映射为绿 `ok`、`denied`/`rejected` 映射为红 `err`、`asked` 映射为橙 `warn`）
- [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 当 Lite-IFC（`cabinet_ask`）或持久化写预算（`write-budget-ask`）的交互审批被用户裁决（`approval/decided`）时，宿主钩子追加一条关联审计记录，准确写明 `outcome`（`allowed-once` 或 `denied`）、`seatId`、`sessionId`、`toolName` 及（若有）`payloadHash`。
2. 「幕僚与档案 → 审计流水」中 `allowed-once` 展示为绿色正常标签、`denied` 展示为红色拦截标签。
3. 在 [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) 补齐允许一次与拒绝双路径测试并通过 `pnpm check`。

## 验收证据

- 宿主集成：[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) 覆盖 `cabinet_ask`（`ifc-transfer`）与 `write`/`edit`（`write-budget-ask`）的 `allowed-once`、`rejected`、`cancelled` 裁决落盘与 `payloadHash` 透传；
- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证审计流水页签中 `asked`（`warn`）、`allowed-once`（`ok`）、`denied`（`err`）标签分级；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-079-081-cdp/report.json`）：`askedWarn: true`、`allowedOk: true`、`deniedErr: true`、`consoleProblems = 0`。
