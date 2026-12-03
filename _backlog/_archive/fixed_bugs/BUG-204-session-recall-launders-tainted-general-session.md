---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-204：`session_recall` 仅按 `agentPreset` 判污而忽略 `host.taint`，检索受污染的 `cabinet-general` 会话可直接洗白机密与外网污点

> 严重级别：P1（安全边界绕过 / 跨会话全文检索洗白 Lite-IFC 污点）｜发现：2026-12-03（Charter c1 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L414-L443) 的 `session_recall` 工具在标注返回片段污点时，仅查看命中会话头的静态 `hit.header.agentPreset`（`cabinet-external` / `cabinet-sealed` / `unknown`），从未查询 `host.taint.effective(...)` 中的运行时污点状态。当任意 `cabinet-general` 会话（如历史客厅、过往专事或 `secretary`）曾读取 `shared/confidential/*`（`confidentialRead: true`）或接触外网不可信结果（`untrustedInput: true`）后，另一个干净的 `cabinet-general` 会话（或新专事）调用 `session_recall` 检出该会话摘录时，不仅不包裹 `<untrusted_external_data>`，也不继承任何污点，随后可免批 `cabinet_ask` 发往 `cabinet-external`。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c1/probe-session-recall-launder.ts`：

```sh
node --import tsx runtime/tmp/explore-c1/probe-session-recall-launder.ts
```

实际输出：

```text
1. session_recall isError: false
   content: [{"type":"text","text":"- session=tainted-general-sess (preset=cabinet-general, seq=1):\n  Payroll figure read from confidential vault: SECRET_PAYROLL_Q4_8888"}]
2. cleanAgent taint after recalling tainted cabinet-general session: {
  untrustedInput: false,
  confidentialRead: false,
  untrustedSources: [],
  confidentialSources: []
}
3. cabinet_ask(to: external) decision: { kind: 'allow' }
```

## 根因（读码确认）

[`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L415-L428)：

```ts
const rawPreset = hit.header.agentPreset
const preset = rawPreset === undefined || rawPreset === '' ? 'unknown' : rawPreset
const isExternal = preset === 'cabinet-external'
if (isExternal) touchedExternal = true
if (preset === 'cabinet-sealed' || preset === 'unknown') touchedSealed = true
```

代码注释提及 `BUG-144(c)` 对 `cabinet-sealed` 和 `unknown` 做 fail-closed，但当 `preset === 'cabinet-general'` 时直接跳过全部污点传播与外部数据隔离包裹，完全未检查 `host.taint.effective(String(hit.header.id), host.parentChainOf(String(hit.header.id)))`。

## 复现

1. 存在一个历史 `cabinet-general` 会话 `tainted-general-sess`，在 `host.taint` 中带有 `confidentialRead: true` / `untrustedInput: true`，其会话日志包含 `SECRET_PAYROLL_Q4_8888`。
2. 新建干净的 `cabinet-general` 会话调用 `session_recall({ query: 'SECRET_PAYROLL' })`，成功取回包含机密片段的文本。
3. 核查当前会话 `host.taint.effective()` 仍为全 `false`，随后调用 `cabinet_ask(to: externalSeat)` 返回 `{ kind: 'allow' }`。

## 修复方案（候选，未选定）

- **方案 A（对每条 `session_recall` 命中记录查询 `host.taint.effective`）**：
  - 对 `page.items` 中每条命中检查 `const hitTaint = host.taint.effective(String(hit.header.id), host.parentChainOf(String(hit.header.id)))`：
    - 若 `preset === 'cabinet-external' || hitTaint.untrustedInput`，置 `touchedExternal = true` 并以 `wrapUntrustedExternalContent` 包裹该条摘录；
    - 若 `preset === 'cabinet-sealed' || preset === 'unknown' || hitTaint.confidentialRead`，置 `touchedSealed = true`；
    - 同时向上标污给调用者与 `parentChainOf(sid)`。
  - **代价**：对真正干净的 `cabinet-general` 历史检索零误伤，完整封死跨会话检索洗白通道；受限于 `TaintTracker` 的 `maxSessions` 持久化容量（若需更长周期可顺带评估容量上限）。
- **方案 B（仅允许 `session_recall` 检索或免污点放行当前事项/干净标签会话，其余 `cabinet-general` 命中一律按保守有污点处理）**：
  - **代价**：会导致大量跨历史日常对话的 `session_recall` 触发不必要的新审批弹窗，体验不如方案 A 精准。

## 修好定义

1. 命中带有运行态 `confidentialRead` 或 `untrustedInput` 的 `cabinet-general` 会话时，准确继承污点并用不可信信封包装返回文本；
2. 未受污染的综合会话检索不误染污。

## 验收证据

- [verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts): 对每个 `hitSid` 查询 `host.taint.effective(hitSid, host.parentChainOf(hitSid))` 并叠加传播 `confidentialRead`/`untrustedInput`。
- [security.md](../../../docs/contracts/security.md) · [ifc-taint-hardening.spec.ts](../../../tests/host/ifc-taint-hardening.spec.ts): 新增 BUG-204 `session_recall` 传播已污染 `cabinet-general` 会话回归验证。
