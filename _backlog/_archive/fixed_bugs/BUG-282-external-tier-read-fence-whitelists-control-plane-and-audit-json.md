---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-282：`cabinet-external` 读围栏放行 `cabinet.yaml`、`dispatches.json`、`shared/*.json` 与 `audit/` 且不置污点

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（`guard.ts` 把写保护写成 `controlPlane ? !isWrite : ...` 意外开放外联席读取主机密派单摘要与审计记录，且不标 `confidentialRead`）｜发现：2026-12-04（源码深度审计（`packages/cabinet-core/src/ifc/guard.ts`、`ifc-hooks.ts`））｜状态：排查中

## 现象与现场证据

1. [guard.ts](../../../packages/cabinet-core/src/ifc/guard.ts#L298-L309) 判断 `controlPlane` 命中 `cabinet.yaml`、`dispatches.json`、`audit/**` 与 `shared/*.json` 时令 `allowedExternal = !isWrite`（对所有读/检索/文档工具全部放行）。
2. [ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L465-L487) 仅对 `confidentialDir` 与其他席 `authorizedDirs` 置 `confidentialRead`，外联席读完含 `cabinet-sealed` 回复摘要的 `dispatches.json` 后可无阻调用 `web_fetch` 外发。

## 根因（读码确认）

- `BUG-143` 修复时旨在拦截控制面写入，却误将控制面读取当作允许清单放行给最低信任的 `cabinet-external` 席位。

## 复现

1. 以 `cabinet-external` 上下文调用 `checkHardGuardSync(extCtx, 'read', { file_path: join(dataDir, 'dispatches.json') })`（或 `shared/matters.json`、`audit/ifc-approvals.jsonl`）。
2. 返回 `undefined`（允许读取），而不是三段式硬拒绝。

## 修复方案（候选，未选定）

- **方案 A**：在 `cabinet-external` 档位下直接对 `controlPlane` 读写一律硬拒（`allowedExternal = false`），仅保留明确非机密的 `shared/MEMORY.md`、`shared/commitments.md`、`USER.md` 读权限（代价：需补 `security-tool-matrix.spec.ts` 控制面只读负例）。
- **方案 B**：若需读某些非敏感结构元信息则通过专用只读工具过滤脱敏字段返回（代价：增加工具面）。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
