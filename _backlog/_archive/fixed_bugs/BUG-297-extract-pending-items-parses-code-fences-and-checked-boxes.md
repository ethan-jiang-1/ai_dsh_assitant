---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-297：`extractPendingItems` 穿透 Markdown 代码块抓取示例待办，且保留已完成 `- [x]` 复选框作「等你拍板」项

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（文档中的示范代码块 `## 待主人拍板` 与已勾选 `- [x]` 任务被当作活待决项污染客厅看板与顶栏徽标）｜发现：2026-12-04（源码深度审计（`packages/cabinet-core/src/roster/matters.ts`））｜状态：排查中

## 现象与现场证据

1. [matters.ts](../../../packages/cabinet-core/src/roster/matters.ts#L260-L314) 逐行扫描 `## 待主人拍板` 与列表项，既未追踪 ```` ``` ````/`~~~` 代码围栏，也未识别任务复选框 `^\[[xX ]\]\s+`。

## 根因（读码确认）

- 缺少代码围栏开关与 GFM task-list 完成状态跳过/前缀清理。

## 复现

1. 向 `extractPendingItems` 传入含 ```` ```md\n## 待主人拍板\n- 示例\n``` ```` 的文本，返回 `pi-1` 假待办。
2. 传入 `## 待确认事项\n- [x] 已确认\n- [ ] 待定`，返回全部两条并保留 `[x]` 字样。

## 修复方案（候选，未选定）

- **方案 A**：引入代码围栏状态跳过代码块内部；遇到 `- [x] ` / `- [X] ` 跳过，遇到 `- [ ] ` 剥除复选框前缀后再抽取 label。
- **方案 B**：仅允许 `extractPendingItems` 抽取标准未完成列表并将任务项格式归一（代价：同 A）。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
