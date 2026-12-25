---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M6, M10]
---

# BUG-1060：R7 共用 fence 解析器后，散文之后的「行内 JSON 围栏」不再被识别——HTTP-200 静默失败告警回归漏报

> 严重级别：P2（`detectSilentMcpFailure` 只用于 `tools/post-execute` 的警示，但 MCP 返回 HTTP-200 `{"ok":false}` 时，该告警是提示模型「不要当作成功」的唯一信号；R7 的 M6 SSOT 改造使旧正则能识别的行内围栏形态回归漏报）｜发现：2026-12-25（Round-8 对抗审计 · r8-ifc-security）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
同一语义的「JSON 围栏在行首」与「JSON 围栏在散文之后且行内闭合」对拍；`extractFirstFencedJsonObject` + `detectSilentMcpFailure` 实测，再拿 R7 之前 `extractFirstJsonObject` 的旧正则 `/```(?:json)?\s*([\s\S]*?)\s*```/iu` 在同一字符串上跑对照。

## 现象与现场证据
```
=== F7 inline fenced JSON after prose is not detected by the new fence scanner ===
{"sample":"```json {\"ok\":false,\"error\":\"rate_limit\"} ```","obj":{"ok":false,"error":"rate_limit"},"silent":"JSON payload reported ok=false despite HTTP-200 transport success"}
{"sample":"Result: ```json {\"ok\":false,\"error\":\"rate_limit\"} ```","obj":null,"silent":"NONE"}
{"sample":"Result:\n```json\n{\"ok\":false,\"error\":\"rate_limit\"}\n```","obj":{"ok":false,"error":"rate_limit"},"silent":"JSON payload reported ok=false despite HTTP-200 transport success"}
```

旧实现对 `Result: ```json {...} ``` ` 的对照：`old regex fenced match: {"ok":false,"error":"rate_limit"}`、`old detectSilentMcpFailure would flag: true`。

## 根因（读码确认）
`core/safety/parse.ts:56-154` 的 `collectFencedJsonBlocks` 用 `OPEN_FENCE_LINE_RE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/u` 逐行扫描，只认「行首围栏」；`blocks` 为空时 `INLINE_FENCED_JSON_RE` 又要求整段 trimmed 文本以围栏开头并以同一围栏结尾。`Result: ```json {...} ``` ` 这种「散文 + 行内围栏」既不满足行首，也不满足整串锚定，于是返回 `undefined`。旧实现用全局 `exec` 正则可在任意位置匹配，因此是 R7 引入的回归。

## 复现
1. `extractFirstFencedJsonObject('Result: ```json {"ok":false,"error":"rate_limit"} ```')` → `undefined`。
2. `detectSilentMcpFailure(同一字符串)` → `undefined`（不告警）。
3. 对照：`Result:\n```json\n{...}\n``` ` → 有对象；纯行内 ` ```json {...} ``` ` → 有对象。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `collectFencedJsonBlocks` 之外补一个「非锚定行内围栏」扫描（复用 `INLINE_FENCED_JSON_RE` 去掉 `^`/`$` 的 `g` 版），或 `extractFirstFencedJsonObject` 在 `blocks` 为空时再跑旧全局正则作为 fallback。代价：两条解析路径需保持同源（可抽 `collectInlineFencedJsonBlocks`）。
- 方案 B：把 `collectFencedJsonBlocks` 扩展为逐行内也能识别 ` ```...``` ` 的行内片段。代价：需处理字符串里的反引号，状态机更复杂。
- 方案 C：不改解析器，接受「行内围栏不算围栏」，但把 `detectSilentMcpFailure` 的兜底改为对 `ok:false`/`"error"` 子串做词法检查。代价：容易误报正文里的示例 JSON。

## 修好定义
- 值域：`Result: ```json {...} ``` ` 现在返回对象且 `detectSilentMcpFailure` 告警；行首围栏/整串围栏/无 JSON 对照保持。`tests/core/ifc-unkeyed-path-fences.spec.ts` 的「extracts inline JSON fences that follow prose ...」覆盖。
- 表示：`collectFencedJsonBlocks` 在行首围栏为空时用非锚定全局正则扫整段，保留 `coversWhole` 语义。
- 时序：不适用（同步解析）。
- 相反证据：旧 anchored 正则只认行首/整串；旧实现（R7 前）全局正则能识别，属回归；新测试保留行首/整串对照。
- 升维：行内围栏的识别必须容忍散文前缀，不能只按行首扫描。
- L1重构：`collectFencedJsonBlocks` 统一返回行首块与行内块（同一数据结构），`extractFirstFencedJsonObject` 与 `detectSilentMcpFailure` 共用。
