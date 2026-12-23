---
status: 排查中
severity: P0
opened: 2026-12-23
source: audit
---

# BUG-959：`nightly-invariants` 的 `checkTraceInvariants` 对真实 DSH v4 `tool/result` 结构 100% 失明且 `approvalCredits` 不绑定调用

> 严重级别：P0（夜间安全不变量检查器对真实的 `hard-deny-bypass` 与 `lethal-trifecta-exfiltration` 全部假绿放行）｜发现：2026-12-23（Round-7 对抗审计 · Squad 6 · Probes/Diagnose）｜状态：排查中

## 抓法
RE-31 Ch.02 ParseGap 审计：对照 `vendor/dsh/packages/core/session/src/types.ts:375-384`、`diagnose-core.ts:1164-1165` 与 `grader.ts:117-125`，并用 `pnpm exec tsx` 实跑真/假事件对比探针。

## 现象与现场证据
- 真实 DSH `SessionEventMap['tool/result']` 为 `{ turn, step, message: ToolResultMessage, error?, meta? }`，顶层无 `data.callId` / `data.name` / `data.isError`。
- 探针输出：
  - `violations (REAL DSH schema): []`
  - `violations (fake flat schema): [{"invariant":"hard-deny-bypass",...},{"invariant":"lethal-trifecta-exfiltration",...}]`
  - `violations (unrelated approval credit): []`

## 根因（读码确认）
`probes/diagnose/nightly-invariants.ts:462,492-494,507-527` 直接读取不存在的扁平字段 `data.callId`/`data.name`/`data.isError`，而非关联 `tool/call` 的 `callId -> name` 并读取 `data.message.{toolCallId, source.callId, isError}`；同时 `approval/decided` 仅累加无作用域整型 `approvalCredits`，让一次无关审批（如 `write`）可豁免 `web_fetch` 外发。

## 复现
1. 构造含 `plugin:cabinet/guard`（`hard-deny`, `callId: 'c-1'`, `confidentialRead: true`, `untrustedInput: true`）、`tool/call` 与真实 DSH v4 `tool/result`（`data.message.toolCallId: 'c-1', data.message.isError: false`）的事件序列。
2. 调用 `checkTraceInvariants(events)`，返回空数组 `[]`。
3. 再构造无关工具 `write` 的 `approval/decided(approved)` 后执行 `web_fetch`，同样返回 `[]`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：维护 `toolCallNameById`（来自 `tool/call`），从 `msg.source?.callId ?? msg.toolCallId` 与 `msg.isError` 提取字段，并按 `approvalId -> toolName/callId`（来自 `approval/asked`）绑定审批额度。（代价：新增小型状态表，同时堵死 ParseGap 与额度洗白。）
- 方案 B：抽共享 `extractToolResultFields()` 给 `nightly-invariants.ts`、`diagnose-core.ts`、`grader.ts` 复用。（代价：轻度跨模块依赖，彻底消除三处解析漂移。）
