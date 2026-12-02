---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-150：`document-reader` 的 `decodeXmlEntities` 遇越界数字实体抛未捕获 `RangeError` 崩溃、先解 `&amp;` 致二次反转义，且未解码十六进制实体

> 严重级别：P2（文档提取工具运行期崩溃与文本失真）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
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

## 修复方案（选定：方案 A）

- **方案 A（选定，原推荐）**：改用单次正则替换 `/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-fA-F]+));/gi` 一次性映射所有命名、十进制与十六进制实体，并对码点校验 `cp >= 0 && cp <= 0x10ffff`（落地时把校验收紧为 XML 1.0 `Char` 产生式并保留原串，见 `## 修好定义` 第 3 条）。优点：单遍扫描、彻底杜绝二次反转义与崩溃；代价：无。
- **方案 B（未采用）**：把 `&amp;` 移至链尾并补 `&#x` 与 `try/catch`。优点：改动行数最少；缺点：多遍扫描不如单遍替换清晰严谨。

## 修好定义

1. 单遍替换：用一条 `/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-fA-F]+));/gi` 一次性映射命名、十进制与十六进制实体；`&amp;lt;` 只解开一层得到字面量 `&lt;`，绝不二次反转义成 `<`。
2. 十六进制实体（`&#x26;`、`&#x4E2D;&#x6587;`、`&#x2014;`、`&#x1F600;`）与十进制实体（`&#38;`）等价解码。
3. 码点校验按 XML 1.0 `Char` 产生式（`0x9`、`0xA`、`0xD`、`0x20–0xD7FF`、`0xE000–0xFFFD`、`0x10000–0x10FFFF`）；越界值（`&#999999999;`）、代理区（`&#xD800;`）与控制字符一律保留原实体串，永不抛 `RangeError`、也不向正文注入非法字符。（相对方案 A 原文的 `0 <= cp <= 0x10FFFF` 收紧，理由：仅做上界校验仍会放行代理区/控制字符破坏输出文本。）
4. 测试：含 `&#999999999;` 的 `.docx` 正常返回且原样保留该串；`&amp;lt;b&amp;gt;` → `&lt;b&gt;`；`&#x26;` / `&#38;` / `&amp;` → `&`；中文与破折号十六进制实体还原为 `中文 —`；`&#x1F600;` → 😀。

## 验收证据

- 代码：`packages/cabinet-core/src/verify/document-reader.ts`
  - `decodeXmlEntities` 改为单遍正则替换（命名 / 十进制 / 十六进制三选一），命名实体查表，非法码点返回原始实体串。
  - 新增 `isXmlCharCodePoint`（XML 1.0 `Char` 产生式），替代未校验的 `String.fromCodePoint(Number(n))`。
- 测试命令：`node checks/test/run.mjs --lane spec tests/core/document-reader-limits.spec.ts` → `8 executed (8 passed, 0 failed)`（与本轮 BUG-149 共用同一 spec）。
- 断言内容（`tests/core/document-reader-limits.spec.ts`）：`&#999999999;` 与 `&#xD800;` 保留原文且调用不抛错；`Literal &amp;lt;b&amp;gt; and hex &#x4E2D;&#x6587; &#x2014; end` 解码为 `Literal &lt;b&gt; and hex 中文 — end`；`Decimal &#38; hex &#x26; named &amp;` 全部得到 `&`；`&#x1F600;` 得到 😀。
- 类型检查：`pnpm --filter cabinet-core run typecheck` → 通过。
- 旧实现对照探针（scratch，`runtime/tmp/bug149-150-negative-control/probe.ts`）：旧实现遇 `&#999999999;` 抛 `RangeError: Invalid code point 999999999`，`&amp;lt;b&amp;gt;` 被二次反转义为 `Literal <b> ...`；新实现分别返回保留原串与 `Literal &lt;b&gt; ...`。
