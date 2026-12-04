---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-294：`classifyScript` 放行任意含 `/` 字符串，`script: './README.md'` 即可完全绕过 `verify_deliverable` 算术复算门

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（`SCRIPT_PATH_RE` 用斜杠 OR 扩展名，致任意非脚本文件加 `./` 前缀即被视为真实核验脚本跳过算式求值）｜发现：2026-12-04（源码深度审计（`packages/cabinet-core/src/verify/arithmetic-gate.ts`、`verify-tool.ts`））｜状态：排查中

## 现象与现场证据

1. [arithmetic-gate.ts](../../../packages/cabinet-core/src/verify/arithmetic-gate.ts#L69-L79) `SCRIPT_PATH_RE = /[/\\]|\.(?:mjs|cjs|js|ts|py|sh|rb|xlsx?|csv)$/iu`，只要无空格且含 `/` 就返回 `'path'`。
2. [verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L237-L242) `scriptExists` 只核验 `statSync(resolved).isFile()`。

## 根因（读码确认）

- `BUG-134` 修复除法识别后，路径分类正则误放行了含斜杠但非白名单扩展名的普通文件（如 `./README.md`）。

## 复现

1. 在 `deliverables/q4/README.md` 写入 `净利润 99999`，调 `verify_deliverable` 传入 `{ label: '净利润', value: 99999, script: './README.md' }`。
2. `checkArithmetic` 0 报错且交付通过。

## 修复方案（候选，未选定）

- **方案 A**：要求路径脚本在斜杠校验之外还必须以合法脚本/表格扩展名结尾（`\.(?:mjs|cjs|js|ts|py|sh|rb|xlsx?|csv)$`），绝不接受 `.md`/`.txt`/无扩展名路径作为算术脚本（与 `verify-tool.ts` 双端一致）。
- **方案 B**：对声明为 `.md` 等非计算格式的 `script` 返回专门可读拒绝说明引导改用 `cabinet_calc` 算式或真实脚本（代价：同 A）。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
