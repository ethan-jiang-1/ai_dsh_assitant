---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-315：`self-containment.mjs` 包外逃逸漏查动态 `import()`/`require()`/`import '...'`；`DSH_NAMED_IMPORT` 漏查 `export { ... } from` 重导出

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（Gate 12 允许包内通过动态导入或重导出引用包外源码与 `@deepseek-ai/*` 不存在运行时符号）｜发现：2026-12-04（源码深度审计（`checks/gates/self-containment.mjs`、`checks/verify/run.mjs`））｜状态：排查中

## 现象与现场证据

1. [self-containment.mjs](../../../checks/gates/self-containment.mjs#L22-L27) 逃逸校验正则仅匹配 `from ['"](\..*?)['"]`，对比第 11 行 `CORE_SPECIFIER` 覆盖了动态/副作用/require，包外相对逃逸被漏检。
2. 第 12/55 行（以及 [checks/verify/run.mjs](../../../checks/verify/run.mjs#L248)）`DSH_NAMED_IMPORT` 仅查 `import { ... } from`，忽略 `export { ... } from '@deepseek-ai/...'` 产物重导出。

## 根因（读码确认）

- 静态导入形式正则覆盖不一致。

## 复现

1. 在 `packages/dsh-smart-assistant/src/index.ts` 加 `await import('../../../tools/dev/tmp.mjs')` 或 `export { NotExported } from '@deepseek-ai/dsh-session'`。
2. 运行 Gate 12 `pnpm verify`（或在 `v2-gates` 调用内核），逃逸项返空数组。

## 修复方案（候选，未选定）

- **方案 A**：包外相对逃逸检测统一匹配 `(?:from|import|require)\s*(?:\(\s*)?['"](\..*?)['"]`（兼含副作用 `import '..'`）；`DSH_NAMED_IMPORT` 扩充至 `\b(?:import|export)\s+[^;{}]*\{([^}]+)\}\s*from`。
- **方案 B**：直接借助 `rolldown`/TS AST 或打包元信息输出检查外部模块清单与绑定（代价：增加脚本解析耗时）。

## 修好定义

- 按 Slice 1 根因修复基础设施、测试跑器、Eval、门禁、探针或发包链路，补齐互补反例并经 checks 门禁套验证通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 1）
- 关联验证套件：[tests/checks/](../../../tests/checks/README.md) · [checks/gates/](../../../checks/gates/shared.mjs) · [checks/test/run.mjs](../../../checks/test/run.mjs) · [checks/eval/](../../../checks/eval/lib/harness-adapter.mjs)
- 验证结果：`pnpm test:checks` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke`；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
