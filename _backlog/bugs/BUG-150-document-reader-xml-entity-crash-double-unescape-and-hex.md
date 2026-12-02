---
status: 排查中
severity: P2
opened: 2026-12-02
---

# BUG-150：`document-reader` 的 `decodeXmlEntities` 遇越界数字实体抛未捕获 `RangeError` 崩溃、先解 `&amp;` 致二次反转义，且未解码十六进制实体

> 严重级别：P2（文档提取工具运行期崩溃与文本失真）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：排查中

`.docx`/`.xlsx`/`.pptx` 文档内常见十六进制 XML 实体（如 `&#x4E2D;&#x6587;`、`&#x2014;`）与转义字面量（`&amp;lt;`）。实测表明 `decodeXmlEntities` 遇到越界数字实体会直接抛未捕获 `RangeError` 打断 `read_document`，先解 `&amp;` 导致字面量 `&lt;b&gt;` 被二次反转义成 `<b>`，且完全未解码十六进制实体。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-03-document-reader.ts` 实测输出：

1. **未捕获 `RangeError` 崩溃**：`.docx` 含 `<w:t>&#99999999;</w:t>` → 直接抛出 `RangeError: Invalid code point 99999999 at decodeXmlEntities (packages/cabinet-core/src/verify/document-reader.ts:96:52)`。
2. **二次反转义 + 漏解十六进制实体**：`.docx` 含 `<w:t>Literal &amp;lt;b&amp;gt; and hex &#x4E2D;&#x6587; &#x2014; end</w:t>` → 实际输出 `'L1: Literal <b> and hex &#x4E2D;&#x6587; &#x2014; end'`。

## 根因（读码确认）

[document-reader.ts:89-97](../../packages/cabinet-core/src/verify/document-reader.ts#L89-L97)：
1. `.replace(/&amp;/g, '&')` 排在 `&lt;` / `&gt;` / `&#(\d+);` 之前，把 `&amp;lt;` 先解成 `&lt;` 再二次解成 `<`；
2. `String.fromCodePoint(Number(n))` 未校验 `0 <= cp <= 0x10ffff`；
3. 缺少 `&#x([0-9a-fA-F]+);` 十六进制实体解码。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-03-document-reader.ts`。
2. 观察第 1 节抛出未捕获 `RangeError: Invalid code point 99999999`。
3. 观察第 2 节输出 `Literal <b> and hex &#x4E2D;&#x6587; &#x2014; end`。

## 修复方案（候选，未选定）

- **方案 A（推荐）**：改用单次正则替换 `/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-fA-F]+));/gi` 一次性映射所有命名、十进制与十六进制实体，并对码点校验 `cp >= 0 && cp <= 0x10ffff`（非法值保留原串或替换 `\uFFFD`）。优点：单遍扫描、彻底杜绝二次反转义与崩溃；代价：无。
- **方案 B**：把 `&amp;` 移至链尾并补 `&#x` 与 `try/catch`。优点：改动行数最少；缺点：多遍扫描不如单遍替换清晰严谨。
