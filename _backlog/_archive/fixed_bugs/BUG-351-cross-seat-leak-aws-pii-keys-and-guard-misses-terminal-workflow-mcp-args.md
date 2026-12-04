---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-351：`evaluateCrossSeatTransfer` 漏放 AWS/OpenAI 新密钥与身份证手机号到外联席，且 `guard.ts` 漏挡 `terminal_open`/`workflow` 与非 `url` 浏览器参数

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 从高密级（`confidential`）协调席向情报外联席（`cabinet-external`，`internal`）跨席委派时，`detectSensitiveBriefPayload` 与 `evaluateCrossSeatTransfer` 未识别 AWS Access Key（`AKIA...`）、OpenAI 项目密钥（`sk-proj-...`）、中国 18 位身份证号/11 位手机号，以及不带 `shared/` 前缀的 `confidential/...` 相对路径，直接按 `kind: 'allow', cleanQuery: true` 静默放行，不触发任何审批弹窗。
2. `checkHardGuardSync` 的 `SHELL_TOOLS` 仅列举 `bash`/`pwsh`/`shell`，遗漏 `terminal_open` 等终端工具，对 `cabinet-sealed` 的 `workflow` 工具调用也返回 `undefined` 放行；此外 `extractUrlArgs` 仅检查少数键名，对 `mcp__*` 工具传入 `target` 等字段传递 `file:///etc/passwd` 返回 `undefined` 放行。

## 复现线索

1. 源码位置：[taint.ts](../../../packages/cabinet-core/src/ifc/taint.ts#L297-L360) 与 [guard.ts](../../../packages/cabinet-core/src/ifc/guard.ts#L44-L48)、[paths.ts](../../../packages/cabinet-core/src/ifc/paths.ts#L193-L201)。
2. `tsx` 直接实测输出：
   - `[CORE7] transferAws: {"kind":"allow",...,"cleanQuery":true}`
   - `[CORE8B] transferPII: {"cnId":"allow","cnPhone":"allow","openaiNewSk":"allow","privateKeyEc":"ask","confRel":"allow"}`
   - `[CORE7] guardTests` 中 `sealedWorkflow`、`sealedTerminalOpen`、`mcpArrayUrl` 均返回 `undefined`（放行）。

## 修复方案（候选，未选定）

- 扩充 `detectSensitiveBriefPayload` 规则库（AWS `AKIA`、`sk-proj-`、常见 PII 号段、机密文件名关键词），收紧下行 `cleanQuery` 条件。
- 将 `terminal_*` 纳入 `SHELL_TOOLS`、评估 `cabinet-sealed`/`external` 的 `workflow` 访问策略，并在 `extractUrlArgs` 递归扫描 `mcp__*` 全量字符串参数中的危险协议前缀。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
