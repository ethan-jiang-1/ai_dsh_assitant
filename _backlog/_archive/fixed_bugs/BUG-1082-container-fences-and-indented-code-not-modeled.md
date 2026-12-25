---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M6, M8]
---

# BUG-1082：blockquote / 列表内围栏与 4 空格缩进代码未建模——代码示例被当链接，blockquote 引用定义又假绿

> 严重级别：P2（常见 Markdown 容器写法即可触发误报；`> [ref]: missing.md` 这种合法定义还造成断链漏报（假绿））｜发现：2026-12-25（Round-8 对抗审计 · r8-verify-roster）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
CommonMark 容器差分：blockquote fenced code、list 内 fenced code、4-space indented code、blockquote 内 link reference definition。

## 现象与现场证据
```
blockquote fence: {"problems":[{"line":2,"label":"q","target":"missing.md","reason":"missing"}]}
blockquote ref def: {"problems":[]}
indented code link: {"problems":[{"line":1,"label":"x","target":"missing.md","reason":"missing"}]}
list fence: {"problems":[{"line":4,"label":"x","target":"missing.md","reason":"missing"}]}
```
即 `> ```\n> [q](missing.md)\n> ``` ` 是 blockquote 内围栏代码（应忽略），却报 line 2 missing；`- item\n\n    ```...` 列表内围栏同样；4 空格缩进的一行代码也报；`> [ref]: missing.md` 是 blockquote 内合法定义，`[text][ref]` 却零问题。

## 根因（读码确认）
`core/verify/markdown-scan.ts:29` 的 `FENCE_RE` 只允许列首 0–3 空格（`:32-62` 逐行 `FENCE_RE.exec(raw)`）；`:213` 的 `LINK_DEF_RE` 也只匹配列首 0–3 空格。`scanMarkdownLines` 没有 CommonMark 的容器块模型（blockquote `>` 前缀、列表项内容缩进）。BUG-980 的修法把「4 空格缩进的 backtick」明确排除出围栏（符合 CommonMark），但 CommonMark 同时把 4 空格缩进行当作 indented code block——当前扫描器对两者都不建模。

## 复现
1. `checkRelativeLinks('> ```\n> [q](missing.md)\n> ```\n', dir)` → 报 missing。
2. `checkRelativeLinks('- item\n\n    ```\n    [x](missing.md)\n    ```\n', dir)` → 报 missing。
3. `checkRelativeLinks('    [x](missing.md)\n', dir)` → 报 missing。
4. `checkRelativeLinks('[text][ref]\n\n> [ref]: missing.md\n', dir)` → 零问题。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在行扫描器前加「容器前缀剥离」：逐行算出 blockquote 深度与列表项内容缩进，把容器内容行归一化到列首后再套现有围栏/缩进代码判定；同时把 4 空格缩进行标为 indented code（不是 fence）。代价：中，需保证 BUG-980 的 4-space backtick 行为不变。
- 方案 B：只做最小修复——`FENCE_RE` 先剥掉若干 `>` + 空格前缀再匹配；对 4 空格行仅在「当前行及后续连续缩进行」范围内标 `inFence`。代价：小；列表嵌套仍可能漏。
- 方案 C：引入/实现 CommonMark block parser，统一输出 `inFence` 与 link defs。代价高，收益是同时关闭整类 ParseGap。

## 修好定义
- 值域：blockquote 围栏、列表内围栏、列表标记行围栏、4 空格 indented code 都被当代码忽略；blockquote 内引用定义能被识别。`tests/core/markdown-scan-invariants.spec.ts` 的「treats blockquote and list-item fences as code」「treats a four-space indented line as an indented code block, not a link」覆盖。
- 表示：`ScannedMarkdownLine.content` 去 blockquote 前缀与列表续行缩进；`inFence` 覆盖容器围栏与缩进代码；link def 用 content。
- 时序：不适用（静态扫描）。
- 相反证据：BUG-980 只把 4 空格 backtick 排除出围栏，未建模 indented code；无测试要求容器围栏当正文。
- 升维：CommonMark 容器块模型需要容器前缀归一化 + 缩进代码状态。
- L1重构：`scanMarkdownLines` 统一容器前缀/缩进代码/围栏状态机，所有消费者用 `content`。
