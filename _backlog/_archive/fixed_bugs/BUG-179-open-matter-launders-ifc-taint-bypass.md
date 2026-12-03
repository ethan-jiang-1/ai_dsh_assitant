---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-179：`cabinet_open_matter` 洗白 `confidentialRead` / `untrustedInput` 污点并绕过 Lite-IFC 向外外发审批门

> 严重级别：P1（安全边界绕过 / Lite-IFC 机密外发审批失效）｜发现：2026-12-03（Charter c1 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L191-L293) 的跨席降密门禁仅拦截 `cabinet_ask`，完全放行 `cabinet_open_matter`；同时 [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1949-L2023) 的 `openMatter` 新建独立专事根会话时既不向 `initialSeat`（`cabinet-external`）做 Lite-IFC 检查，也不将 `originSessionId` 的 `confidentialRead` / `untrustedInput` 污点继承到新建专事会话，使被机密污染的客厅会话可通过 `cabinet_open_matter` 洗白污点并免批外发至外部档专席。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c1/probe-open-matter-bypass.ts`（基于真实 `mountCabinetRealHarness`）：

```sh
node --import tsx runtime/tmp/explore-c1/probe-open-matter-bypass.ts
```

实际输出：

```text
1. Chief read confidential isError: false
2. Chief Lobby taint: {
  untrustedInput: false,
  confidentialRead: true,
  untrustedSources: [],
  confidentialSources: [
    '/Users/bowhead/ai_dsh_assitant/runtime/tmp/cabinet-real-Sku8D7/dsh-home/cabinet/shared/confidential/payroll.txt'
  ]
}
3. Direct cabinet_ask decision kind: ask
4. cabinet_open_matter pre-execute decision kind: allow
5. Created Matter sessionId: sess-test-0002 taint: {
  untrustedInput: false,
  confidentialRead: false,
  untrustedSources: [],
  confidentialSources: []
}
6. Matter session cabinet_ask decision: { kind: 'allow' }
```

同一客厅会话读取 `shared/confidential/payroll.txt` 后，直接调用 `cabinet_ask` 发往外部档会触发 `ask` 审批卡，但改调 `cabinet_open_matter`（含 `brief`、`contextFiles` 与 `initialSeat`）直接返回 `allow`，新开的专事根会话 `sess-test-0002` 污点归零，随后即可免审批 `cabinet_ask` 发往外部档。

## 根因（读码确认）

1. [`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L192) 的 `1b. Cross-seat Lite-IFC gate` 仅判断 `if (exec.name === 'cabinet_ask')`，未对同样能向低密级 `initialSeat` 投递简报与附件的 `cabinet_open_matter` 做任何 `evaluateCrossSeatTransfer` 检查。
2. [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1949-L2023) 的 `openMatter` 创建全新根会话 `matterSid` 并将 `cleanBrief`、`contextFiles` 与自动委派指令（`"请立即调用 cabinet_ask ... 委派给 ..."`）写入新会话首轮消息，但全程未读取 `originSessionId` 的有效污点，也未向 `host.taint` 传递或继承 `confidentialRead` / `untrustedInput`。

## 复现

1. 在基于真实 `mountCabinetRealHarness` 的测试会话中，让主席位（`cabinet-general`）读取 `shared/confidential/payroll.txt`，确认 `confidentialRead === true`。
2. 观察直接调用 `cabinet_ask` 至 `cabinet-external` 席位返回 `{ kind: 'ask' }`。
3. 改调 `cabinet_open_matter`（传入带机密内容的 `brief`、`contextFiles` 及 `initialSeat` 指向 `cabinet-external`），观察 `tools/pre-execute` 返回 `allow`，新建专事会话污点为 `{ confidentialRead: false, untrustedInput: false }`，且在专事会话内调用 `cabinet_ask` 至同一外部档返回 `{ kind: 'allow' }`。

## 修复方案（候选，未选定）

- **方案 A（`ifc-hooks.ts` 前置拦截 + `openMatter` 污点继承）**：
  - 在 `ifc-hooks.ts` 对 `cabinet_open_matter`：若 `initialSeat` 解析为低密级外部席位，或源会话已具 `confidentialRead` 且携带 `brief`/`contextFiles` 触发外部派发风险，直接以源会话有效污点调用 `evaluateCrossSeatTransfer`（需主人确认 `ask`）；
  - 并在 `openMatter` 创建 `matterSid` 后，若 `originSessionId` 存在 `confidentialRead` 或 `untrustedInput`，按源追踪记录继承给 `matterSid`。
  - **代价**：若主人在已读过机密的同一个客厅窗口新开本应干净的独立专事，新专事也会继承污点（需主人另开干净客厅窗口才能做无污点公网调研）。
- **方案 B（仅在 `openMatter` 交接载荷/目标跨密级时拦截审批，并按需标记污点）**：
  - 当源会话 `confidentialRead === true` 且 `cabinet_open_matter` 传入 `initialSeat` 为 `cabinet-external`（或携带机密 `contextFiles`）时在 `tools/pre-execute` 触发 `ask`；并仅在传入敏感 `contextFiles` 或 `confidentialRead` 上下文交接时继承 `confidentialRead`（或允许交接时显式声明隔离，不透传上游机密上下文）。
  - **代价**：若 `brief` 中由模型摘要带入了原客厅读过的机密内容而不带 `contextFiles`，不继承污点仍可能存在摘要级泄密风险。

## 修好定义

1. 当源会话携带 `confidentialRead` 与 `untrustedInput` 时，`cabinet_open_matter` 面向外联专席在 preTool 阶段触发审批拦截；
2. 新建专事会话初始化时继承 `originSessionId` 污点与机密 `contextFiles` 的 `confidentialRead` 污点。

## 验收证据

- [ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts): 将 Lite-IFC 跨席审批门从仅 `cabinet_ask` 扩展至 `cabinet_open_matter`（查验 `initialSeat`）。
- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts): `openMatter` 在提交专事后将来源会话 `confidentialRead`/`untrustedInput` 与机密 `contextFiles` 传播至 `matterSid`。
- [security.md](../../../docs/contracts/security.md) · [ifc-taint-hardening.spec.ts](../../../tests/host/ifc-taint-hardening.spec.ts): 同步安全契约并由 BUG-179 回归用例实证拦截与继承。
