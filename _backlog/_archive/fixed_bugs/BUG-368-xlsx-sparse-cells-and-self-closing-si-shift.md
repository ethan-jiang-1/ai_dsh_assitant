---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-368：`extractXlsxLines` 遇稀疏/自闭空单元格整体左移错列，且自闭 `<si/>` 导致 `sharedStrings` 下标整体错位

> 严重级别：P1（结构化表格核验静默串列与错误文本替换）｜发现：2026-12-05（Charter 3 源码审计 + `tsx` 复现探针）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：[`packages/cabinet-core/src/verify/document-reader.ts`](../../../packages/cabinet-core/src/verify/document-reader.ts#L239-L242)、[`document-reader.ts`](../../../packages/cabinet-core/src/verify/document-reader.ts#L311-L340)
- 跑过：`pnpm exec tsx runtime/tmp/scratch/charter-3/repro-xlsx.ts`
- 看到输出：
  - Case A（中间列为空的稀疏 XLSX）：表头 `Dept\tBonus\tSalary`，第 3–5 行被提取为 `Sales\t50000`、`Sales\t60000`、`Sales\t70000`（`Salary` 数值全部左移落入 `Bonus` 列）；
  - Case B（`sharedStrings.xml` 含自闭 `<si/>`）：第 2 行预期 `Item\tCONFIDENTIAL_LOSS\tNET_PROFIT` 被错读成 `Item\tNET_PROFIT\t3`。

## 根因（读码确认）
1. `extractXmlElements`（`document-reader.ts:239-242`）遇自闭标签（`/>`）直接 `continue` 跳过；在 `extractXlsxLines`（第 321-340 行）中，循环只按出现的 `<c>` 顺序 `cells.push(...)`，不解析单元格 `r="C2"` 的列坐标，且忽略省略空单元格、自闭 `<c r="B3" s="1"/>` 与无 `<v>`/`<t>`/`<f>` 的带样式空单元格 `<c r="B4" s="1"></c>`，导致右侧全部列左移错配到错误表头（BUG-357 仅补了 `<f>` 公式空值，未处理空单元格与坐标对齐）。
2. `extractXmlElements(sharedStringsXml, 'si')`（第 311 行）同样跳过自闭 `<si/>`，令该索引之后的全部 `sharedStrings[i]` 发生 `-1` 及以上下标偏移，轻则回退为原始数字索引，重则把相邻字符串张冠李戴。

## 复现
1. 构造含表头 `Dept | Bonus | Salary` 与 `Bonus` 列留空的稀疏 `.xlsx`（分别测试省略单元格、`<c r="B3" s="1"/>`、`<c r="B4" s="1"></c>`），及 `sharedStrings.xml` 含 `<si/>` 的 `.xlsx`。
2. 运行 `pnpm exec tsx runtime/tmp/scratch/charter-3/repro-xlsx.ts` 调用 `extractDocumentText`。
3. 观察列数据全部左移至 `Bonus` 列，且 `sharedStrings` 发生串值。

## 修复方案（候选，未选定）
- 方案 A：在 `extractXlsxLines` 解析 `<c r="([A-Z]+)\d+">` 的 0-based 列号并补齐中间空串 `''`（无 `r=` 时退回顺序追加），同时为 `extractXmlElements` 增加保留自闭元素的选项供 `sharedStrings` `<si/>` 与 `<c .../>` 使用。（代价：极少增量逻辑、零第三方依赖，可精确还原稀疏表列。）
- 方案 B：在 `document-reader.ts` 抽取统一的轻量 XML 元素扫描器（支持自闭标签并输出 `selfClosing` 标志），统一服务于 `docx`/`pptx`/`xlsx`。（代价：改动面略大于方案 A，但可消除多处 XML 自闭标签隐患。）

## 修好定义

- extractXlsxLines 按单元格列坐标映射保留空列并保持 sharedStrings 遇到自闭 `<si/>` 时索引不偏移。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 1）
- 关联验证套件：[document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
