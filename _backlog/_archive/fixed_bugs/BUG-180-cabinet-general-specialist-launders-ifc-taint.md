---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-180：向 `cabinet-general` 专席（如默认 `secretary`）派单会洗白 `confidentialRead` / `untrustedInput` 污点，绕过 Lite-IFC 向外外发审批门

> 严重级别：P1（安全边界绕过 / 多席链式机密洗白）｜发现：2026-12-03（Charter c1 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L422-L425) 的 `taintAncestors` 对所有经 `cabinet_ask` 绑定的专席子代理跳过向上传污点，交由 [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1079-L1090) 的 `propagateDispatchResultTaint` 结算；但 `propagateDispatchResultTaint` 仅按静态 `targetSeat.preset`（`cabinet-sealed` / `cabinet-external`）分支，完全忽略目标会话在运行期实际积累的 `TaintTracker` 状态。导致默认 4 席中属于 `cabinet-general` + `clearance: confidential` 的 `secretary` 读取机密后回传给 `chief`，`chief` 的 `confidentialRead` 仍为 `false`，可免批 `cabinet_ask` 外发至 `cabinet-external`（`research`）。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c1/probe-secretary-launder.ts`：

```sh
node --import tsx runtime/tmp/explore-c1/probe-secretary-launder.ts
```

实际输出：

```text
1. Chief taint after secretary read confidential & returned: {
  untrustedInput: false,
  confidentialRead: false,
  untrustedSources: [],
  confidentialSources: []
}
2. Chief cabinet_ask(to: research) decision: { kind: 'allow' }
```

`secretary` 读完 `shared/confidential/payroll.txt` 并将内容回传给 `chief` 后，`chief` 的 `confidentialRead` 依然保持 `false`，随后 `chief` 向 `research`（`cabinet-external`）发起 `cabinet_ask` 直接返回 `{ kind: 'allow' }`，跳过全部 Lite-IFC SHA-256 审批。

## 根因（读码确认）

1. [`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L422-L425) 的 `taintAncestors` 判断：
   ```ts
   if (host.getSubagentSeatBinding(fromSid) !== undefined) return
   ```
   将 `cabinet_ask` 派出的专席子代理的回流污点完全委托给 `RosterBridge`。
2. [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1079-L1090) 的 `propagateDispatchResultTaint`（在第 `1064`、`2586`、`2885` 行被调用）仅根据静态 `targetSeat.preset` 判污：
   - `targetSeat.preset === 'cabinet-sealed'` → `markConfidential`；
   - `targetSeat.preset === 'cabinet-external'` → `markUntrusted`；
   - 其余所有 `cabinet-general` 专席（例如默认名册 [`seeds/default-showcase/cabinet.yaml`](../../../packages/dsh-smart-assistant/seeds/default-showcase/cabinet.yaml#L28-L44) 中 `preset: cabinet-general, clearance: confidential` 的 `secretary`）既不会因运行期读取 `shared/confidential/` 或授权私有目录而向调用方传播 `confidentialRead`，也不会因调用 `mcp__*` / 外部工具而传播 `untrustedInput`。

## 复现

1. 使用包含 `chief`（`cabinet-general`）、`secretary`（`cabinet-general`, `clearance: confidential`）与 `research`（`cabinet-external`）的默认 4 席配置。
2. `chief` 发起 `cabinet_ask(to: 'secretary', brief: 'Read shared/confidential/payroll.txt', wait: true)`，`secretary` 在子会话内读取 `shared/confidential/payroll.txt` 并返回结果。
3. 核查 `host.taint.effective(chiefSessionId)` 为 `{ confidentialRead: false, untrustedInput: false }`；随后 `chief` 调用 `cabinet_ask(to: 'research', ...)`，Lite-IFC 门禁返回 `{ kind: 'allow' }` 而非 `{ kind: 'ask' }`。

## 修复方案（候选，未选定）

- **方案 A（在 `propagateDispatchResultTaint` 中一并继承目标会话实际运行时污点）**：
  - 向 `propagateDispatchResultTaint` 传入 `targetSessionId`（同步/异步的 `childSid` 或 `targetSid`），读取目标会话及其子链的 `taint.effective(targetSessionId)`：
    - 若 `targetSeat.preset === 'cabinet-sealed' || targetTaint.confidentialRead`，向 `callerSessionId` 调用 `markConfidential`；
    - 若 `targetSeat.preset === 'cabinet-external' || targetTaint.untrustedInput`，向 `callerSessionId` 调用 `markUntrusted`（并按需包装不可信外部数据）。
  - **代价**：保留事项间与干净任务的最小污点范围（干净 `secretary` 任务不误伤），需核对全 3 处调用点（异步结算、同步 `spawn` 结算、同步根会话兼容结算）并注意不要把 `callerSessionId` 自身反向传进 `parentChainOf` 造成自锁。
- **方案 B（在 `ifc-hooks.ts` 的 `taintAncestors` 中取消对专席子代理的豁免）**：
  - 当 `fromSid` 读机密/不可信输入时直接沿 `parentChainOf` 向上标污到直接父会话（或排除跨事项不隔离的场景）。
  - **代价**：若 `wait: false` 异步子代理被中止或结果尚未回传父会话，`parentChainOf` 提前污染父会话可能引起误拦截，且无法覆盖旧根会话直连路径；相比之下方案 A 更契合事项隔离契约。

## 修好定义

1. `propagateDispatchResultTaint` 独立传播 `confidentialRead` 与 `untrustedInput`（无 `else if` 遮蔽）；
2. 受污染 `cabinet-general` 专席回复经由 `flushSettlements` 与同步返回路径回传污点并用不可信引号信封包装。

## 验收证据

- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts): 修复 `propagateDispatchResultTaint` 与 3 处派单收尾调用点，传播目标会话真实运行态污点。
- [ifc-taint-hardening.spec.ts](../../../tests/host/ifc-taint-hardening.spec.ts): 新增 BUG-180 实环测试覆盖受污染 `cabinet-general` 专席经子代理/主根传播 `confidentialRead` 与 `untrustedInput`。
