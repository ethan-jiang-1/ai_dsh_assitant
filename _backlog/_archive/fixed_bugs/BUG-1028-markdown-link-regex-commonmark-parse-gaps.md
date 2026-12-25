---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M6, M8]
---

# BUG-1028：`extractMarkdownLinks` 的扁平正则不懂 CommonMark 的嵌套标签/括号目的地/转义，链接门禁既假绿又假红

> 严重级别：P1（`checkRelativeLinks('[见 [附录 A]](missing.md)')` 与 `[![alt](exists.md)](missing.md)` 返回零问题——断链假绿；`[x](doc(1).md)`、`[x](exists.md "t (v)")`、`\[x\](missing.md)` 又误报 missing）｜发现：2026-12-25（Round-8 对抗审计 · r8-cross-layer-diff + r8-verify-roster）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
在临时目录放一个存在的 `exists.md`，对 7 种 CommonMark 写法分别调 `checkRelativeLinks` / `extractMarkdownLinks`，与 CommonMark §6.3/§6.5/§6.6 的语义对拍（差分 ParseGap，RE-31 Ch.02）。

## 现象与现场证据
`pnpm exec tsx runtime/tmp/scratch/round8/r8-cross-layer-diff/probe-links-parsegap.ts` 输出：

```
CASE simple-missing -> [{"line":1,"label":"x","target":"missing.md","reason":"missing"}]
CASE nested-bracket-label -> []
   links: []
CASE image-inside-link -> []
   links: [{"label":"![alt","target":"exists.md","kind":"inline"}]
CASE balanced-paren-dest -> [{"line":1,"label":"x","target":"doc(1","reason":"missing"}]
CASE title-with-paren -> [{"line":1,"label":"x","target":"exists.md \"t (v","reason":"missing"}]
CASE escaped-bracket -> [{"line":1,"label":"x\\","target":"missing.md","reason":"missing"}]
```

判读：
- `[见 [附录 A]](missing.md)` 标签含平衡方括号，是真链接 → 探针 `[]`（漏）。
- `[![alt](exists.md)](missing.md)` 链接文本里嵌图片，是真链接 → 探针只提取到内层图片链接，外层 `missing.md` 漏。
- `[x](doc(1).md)` 目的地允许平衡括号 → 被截成 `doc(1` → 误报 missing。
- `[x](exists.md "t (v)")` 双引号标题内可有括号 → 被截成 `exists.md "t (v` → 误报。
- `\[x\](missing.md)` 反斜杠转义后是纯文本 → 仍当链接报 missing。
- `[a [b]](missing.md)`（`probe-md2.mts`）→ 零问题（假绿）。

## 根因（读码确认）
`core/verify/markdown-scan.ts:253` 的 `MARKDOWN_LINK_RE` 用 `[^\]]*` 取 label、`[^)\n]+` 取 target：不支持平衡方括号/圆括号、无 `\` 转义感知；`cleanMarkdownLinkDestination`（:220-224）只剥引号标题不剥 `(...)` 标题。消费点 `core/verify/links.ts:66` 与 `core/verify/citations.ts:366,381`。同文件 `scanMarkdownLines` 已用围栏感知，但链接提取仍是手写扁平正则。

## 复现
1. 在 `dir` 放 `exists.md` 与 `doc(1).md`。
2. `checkRelativeLinks('[见 [附录 A]](missing.md)', dir)` → `{problems: []}`；`[![alt](exists.md)](missing.md)` → `{problems: []}`。
3. `checkRelativeLinks('[x](doc(1).md)', dir)` → 报 target `doc(1` missing；`[x](exists.md "t (v)")` → 报 target `exists.md "t (v` missing；`\[x\](missing.md)` → 报 missing。
4. 或直接跑上面的 probe 脚本。

## 修复方案（候选，未选定）
- 方案 A（推荐）：把正则换成一个小的 CommonMark 行内链接 tokenizer：括号平衡（`[`/`]`、`(`/`)`）、`\` 转义、`<...>` 目的地、三种标题形式；保留 `rawStart/rawEnd` 偏移（`citationsFromRecord` 依赖它切 `stripped`）。代价：中，只改 `markdown-scan.ts` + 补单测，无新依赖。
- 方案 B：只做最小补丁——按平衡方括号找 label、目的地按平衡括号读到匹配 `)`、跳过 `\` 前一个字符。代价：小，但仍是手写部分 CommonMark，可能留新洞。
- 方案 C：引入/内嵌一个 CommonMark inline parser。代价：大，且违反「不装重包」纪律，不推荐。

## 修好定义
- 值域：嵌套标签 `[见 [附录 A]]`、嵌套图片、平衡括号目的地、`(title)` 标题、反斜杠转义都按 CommonMark 处理；`checkRelativeLinks` 不再假绿/假红。`tests/core/markdown-scan-invariants.spec.ts` 的「handles nested labels, nested images, balanced destinations, quoted titles and escapes」覆盖。
- 表示：行内 tokenizer 跟踪方括号/圆括号深度、`\` 转义、`<...>` 目的地、三种标题；保留 rawStart/rawEnd。
- 时序：不适用（静态扫描）。
- 相反证据：BUG-987 的扁平正则只覆盖 5 个 ParseGap；既有测试里的 `javascript:alert(1)` 目标已按新 tokenizer 的平衡括号规则对齐（合同：CommonMark 允许括号目的地）。
- 升维：行内链接是 CommonMark 词法问题，扁平正则无法覆盖；tokenizer 是最高可机械层。
- L1重构：`extractMarkdownLinks` 改为字符扫描 tokenizer，links/citations 共用。
