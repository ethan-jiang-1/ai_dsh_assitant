---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-298：`citationsFromRecord` 不认中文冒号 `：` 与序号列表 `1.`、未剥链接标题且穿透代码块栅栏

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（中文交付写了 `- data/q3.csv：Q3 营收` 会整串变成 `target` 报缺文件；`1.` 编号证据列全被忽略成 0 条引用）｜发现：2026-12-04（源码深度审计（`packages/cabinet-core/src/verify/citations.ts`））｜状态：排查中

## 现象与现场证据

1. [citations.ts](../../../packages/cabinet-core/src/verify/citations.ts#L209-L244) 第 215 行仅匹配 `[-*]` 列表，不匹配 `1.` 有序列表；第 240 行 `colonMatch` 只认 ASCII `:` 漏收中文 `：`。
2. 第 221 行捕获整个 `(...)` 导致 `[Q3](data/q3.csv "title")` 把标题拼进文件路径；未追踪代码围栏致代码注释 `#` 提前终止证据节（行内说明与反引号问题另见 `BUG-346`）。

## 根因（读码确认）

- 证据行解析器缺少中文分隔符、有序列表、链接标题剥离与围栏跟踪。

## 复现

1. 对 `'## 证据\n- data/q3.csv：Q3 营收\n'` 调 `citationsFromRecord` + `checkCitations`：输出 `target: 'data/q3.csv：Q3 营收'` 报 `missing-local-file`。
2. 对 `'## Evidence\n1. data/q3.csv — Q3'` 调 `citationsFromRecord`：返回 `[]`（0 条核验）。

## 修复方案（候选，未选定）

- **方案 A**：支持 `(?:[-*•]|\d+[.)])` 列表、`[:：]` 中英文冒号、剥除 Markdown 链接可选引号标题并跳过 ```` ``` ````/`~~~` 代码块。
- **方案 B**：若未见任何有效列表但章节内确有行内反引号引文则给出提示警告（代价：需避免误报说明性文字）。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
