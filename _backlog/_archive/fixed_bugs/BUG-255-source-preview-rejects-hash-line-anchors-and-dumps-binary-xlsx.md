---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-255：`/api/cabinet.source` 与 `readCitedSource` 拒绝 `#L<N>` 锚点且直接吐出 `.xlsx` 二进制乱码

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `verify_deliverable` 的 `citations.ts` 支持 `#L<N>`（以及 `#p<N>`、`#section=`）多种引用格式，但 `readCitedSource` 与 `/api/cabinet.source` (`handleSource`) 仅能剥离 `:L<N>` 后缀；当交付正文写出 `inbox/dirty-q4.csv#L2` 并通过了交付校验后，用户在右栏原文溯源点击该引用会收到 HTTP `404`（`cited source refused (absent): absent`）。
2. 当引用指向工作区内的 `.xlsx`/`.docx` 等二进制文件（如 `inbox/binary-book.xlsx:L1`）时，`readCitedSource` 直接按 UTF-8 读取文件字节并在 `/api/cabinet.source` 返回 HTTP `200`，把原始 ZIP/PK 二进制字节（`"PK\u0003\u0004..."`）吐给前端源码预览器。

## 复现线索

1. 源码位置：
   - [reader.ts](../../../packages/cabinet-core/src/verify/reader.ts#L171-L215) `parseCitedTarget` / `readCitedSource`。
   - [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L918-L934) `handleSource`。
2. 隔离 CDP 探针（`explore_r3.mjs`）及 `tsx` 实测输出：
   - `[R3] handleSource.hashLine` (`/api/cabinet.source?target=inbox/dirty-q4.csv%23L2`): `{"status":404,"body":{"ok":false,"errorCode":"not_found","reason":"cited source refused (absent): absent"}}`（同文件 `dirty-q4.csv:L2` 返回 `200 ok: true`）。
   - `[R3] handleSource.binXlsx` (`/api/cabinet.source?target=inbox/binary-book.xlsx%3AL1`): `{"status":200,"body":{"ok":true,"path":"inbox/binary-book.xlsx","content":"PK\u0003\u0004\u0014\u0000\u0006\u0000PNG","truncated":false,"highlightLines":[1,1]}}`。

## 修复方案（候选，未选定）

- 将 `parseCitedTarget` 与 `citations.ts#parseCitationLocator` 统一，支持 `#L<N>`、`#p<N>`、`#section=` 并尽量复用 `extractDocumentText` 渲染结构化文档预览。
- 对二进制格式（`.xlsx`/`.docx`/`.pptx`/`.pdf`）不再直接以原始 UTF-8 文本返回；若无提取文本则返回友好占位或调用文档文本抽取。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
