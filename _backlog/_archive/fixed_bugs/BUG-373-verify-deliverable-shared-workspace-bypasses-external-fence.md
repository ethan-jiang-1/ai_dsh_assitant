---
status: 已修
severity: P0
opened: 2026-12-05
---

# BUG-373：`verify_deliverable` 传 `workspace: "<cabinetHome>/shared"` 可绕过 `cabinet-external` 机密库与控制面读围栏

> 严重级别：P0（外联档物理读围栏被绕过，可探测机密文件存在性、行数/页数与正文片段，并逃避污点打标）｜发现：2026-12-05（Charter 1 源码审计 + 真实宿主 `tsx` 复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/cabinet-core/src/ifc/guard.ts`](../../../packages/cabinet-core/src/ifc/guard.ts#L291-L326)
  - [`packages/dsh-smart-assistant/src/host/verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L178-L212)
  - [`packages/cabinet-core/src/verify/citations.ts`](../../../packages/cabinet-core/src/verify/citations.ts#L127-L228)
- 跑过：`TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/scratch/charter-1/repro-bugs.ts`
- 看到输出：
  - `cabinet-external` 席位在交付物引用 `confidential/secret-deal.md#section=...` 与 `matters.json:L1-L1`，并以 `workspace: "<cabinetHome>/shared"` 调用 `verify_deliverable`；
  - `isError = false`，工具返回明确报错对比（对真实内容返回 `section-not-found` 之外的通过、对猜错字符串返回 `section-not-found`、对不存在文件返回 `missing-local-file`），直接暴露 `shared/confidential/` 与控制面 `shared/*.json` 的存在性、行页边界及行文内容。

## 根因（读码确认）
1. `guard.ts:291` 的反向包含检查（`isRecursiveSearch && inside(confidentialCanonical, canonical)`）仅作用于 `RECURSIVE_SEARCH_TOOLS`（`grep`/`glob`），未覆盖 `verify_deliverable` 的 `workspace` 参数；同时 `guard.ts:323` 放行 `cabinet-external` 对 `<cabinetHome>/shared` 根的非写访问。
2. `verify-tool.ts:330` 随后直接用传入的 `workspace` 根打开 `SafeBoundaryFs` 并调用 `checkCitations("<cabinetHome>/shared", citations)`，读取交付物中引用的任意 `confidential/*`（含 `.md`/`.pdf`/`.docx`/`.xlsx`/`.pptx`）与 `shared/*.json` 控制面文件；且 `verify_deliverable` 不在 `READ_TOOLS`（`ifc-hooks.ts:36`）内，连 `cabinet-general` 探测 `shared/confidential/` 时也不会被置位 `confidentialRead`。

## 复现
1. 以 `cabinet-external` 席位在工作台写入包含相对引用的交付物（如 `- [p1](confidential/secret-deal.md#section=GuessText)` 与 `- [p2](matters.json:L1-L1)`）。
2. 调用 `verify_deliverable({ file_path: 'deliverables/.../README.md', workspace: '<cabinetHome>/shared' })`。
3. 观察到 `checkHardGuardSync` 放行调用，工具真实读取并校验 `shared/confidential/` 与 `shared/matters.json` 返回逐条 Oracle 判定。

## 修复方案（候选，未选定）
- 方案 A：在 `guard.ts` 与 `verify-tool.ts` 限制 `verify_deliverable` 的 `workspace` 只能落在 `deskDir` 或本席 `authorizedDirs`（同时对 `verify_deliverable` 的 `workspace` 启用与 `RECURSIVE_SEARCH_TOOLS` 同等的反向包含拦截），并在 `verify-tool.ts` 对每条解析出的引文文件路径补跑 `checkHardGuardSync`。（代价：干净封堵且零误杀，正常交付物只引用工作台或授权目录内文件，绝不以 `shared/` 为工作区。）
- 方案 B：为 `checkCitations` 增加逐文件前置守卫回调（联动 `checkHardGuardSync` 与 `confidentialRead` 污点打标），并在外联席上禁止 `workspace` 指向 `<cabinetHome>/shared`。（代价：提供双层纵深防御，但需将少量守卫签名传入 `verify/`。）

## 修好定义

- verify_deliverable 强制校验 workspace 不得越出 deskDir / authorizedDirs，禁止外联席位经 shared/ 或 advisors/ 读取机密或控制面文件。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 2）
- 关联验证套件：[ifc-taint-hardening.spec.ts](../../../tests/host/ifc-taint-hardening.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
