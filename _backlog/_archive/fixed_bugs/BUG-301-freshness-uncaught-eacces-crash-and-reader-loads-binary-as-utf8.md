---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-301：`checkSourceFreshness` 无 try/catch 遇不可读或删失文件抛出未捕获异常；`readDeliverableBundle` 把二进制文件当 UTF-8 全量读入

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（`verify_deliverable` 遇权限不足源文件即崩溃退出；阅读器遇到无 Markdown 只有 `.pdf/.xlsx` 的交付包会吐出乱码字节）｜发现：2026-12-04（源码深度审计（`packages/cabinet-core/src/verify/freshness.ts`、`reader.ts`））｜状态：排查中

## 现象与现场证据

1. [freshness.ts](../../../packages/cabinet-core/src/verify/freshness.ts#L69-L76) 直接调 `statSync`/`readFileSync` 无 `try/catch`（不同于 `links.ts:67`）。
2. [reader.ts](../../../packages/cabinet-core/src/verify/reader.ts#L105-L128) 用 `fs.readText` 探测目录下每个文件存在性，既会全量以 UTF-8 解码多 MB 二进制文件两次，又在目录仅含 `.pdf`/`.xlsx` 时将二进制原文字节当作 `primaryContent` 返回。

## 根因（读码确认）

- 文件 I/O 缺少错误收敛且复用读全文代替轻量 `stat` 类型判别。

## 复现

1. 工作区内建 `chmod 000` 文件并传入 `verify_deliverable(..., source_fingerprints)`：工具直接抛未捕获 `EACCES` 异常。
2. 创建仅含 `report.pdf` 的 `deliverables/only-pdf/` 后调用 `readDeliverableBundle`：`primaryContent` 含原始 PDF 字节。

## 修复方案（候选，未选定）

- **方案 A**：在 `freshness.ts` 包裹 `try/catch` 转化为结构化 `unreadable` 问题并附可读原因；`reader.ts` 改用 `lstat`/只读扩展名过滤并用 UTF-8 仅读取文本/Markdown 主文档，二进制交 `document-reader` 摘要或占位提示。
- **方案 B**：把 `.pdf`/`.xlsx`/`.docx` 列表展示与 `primaryContent` 文本抽取彻底分离（代价：需同步 `verify-reader.spec.ts`）。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
