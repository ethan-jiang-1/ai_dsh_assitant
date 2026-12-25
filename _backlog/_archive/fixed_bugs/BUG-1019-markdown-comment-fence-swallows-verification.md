---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M6, M8]
---

# BUG-1019：HTML 注释里的围栏起始行会开启永不闭合的围栏，吞掉之后的断链、占位符与 memo 结构

> 严重级别：P1（任意交付 Markdown 里三行 `<!--` / 围栏 / `-->` 就让 `checkRelativeLinks` 报 0 问题、`checkDecisionMemo` 只剩 `事实` 一节且 `placeholders: []`——可触发的核验假绿）｜发现：2026-12-25（Round-8 对抗审计 · r8-verify-roster）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
把 CommonMark HTML 注释块（`<!--` 到 `-->`）当容器，里面放一行三反引号，注释结束后放坏链接/占位符；`checkRelativeLinks` 与 `checkDecisionMemo` 对拍，并直接看 `scanMarkdownLines` 的 `inFence`。

## 现象与现场证据
- 输入 `A = '<!--\n```\n-->\n[broken](missing.md)\n'`：

  ```
  checkRelativeLinks(A, dir) -> {"problems":[]}
  ```

- memo 输入 `['## 事实','ok','<!--','```','-->','TBD','## 假设','x','## 备选方案','x','## 建议','x','## 未决问题','x'].join('\n')`：

  ```
  {"kind":"ok","value":{"sectionsFound":["Facts"],"headings":["事实"],"placeholders":[],"backfills":[]}}
  ```

  即只剩 `事实` 一节，`TBD` 与其余四个必需标题全部消失。
- `scanMarkdownLines(A)` 直接显示 `[1,false,'<!--']、[2,true,'```']、[3,true,'-->']、[4,true,'[broken](missing.md)']`：围栏状态从第 2 行起一直为 `true`。
- 复跑：`pnpm exec tsx runtime/tmp/scratch/round8/r8-verify-roster/probe-batch.mts`（第 1 段输出如上，exit 0）。

## 根因（读码确认）
`scanMarkdownLines`（`packages/dsh-smart-assistant/src/core/verify/markdown-scan.ts:32-62`）只维护 `fence` 一个状态，不认识 HTML 注释；`stripHtmlCommentsFromLines` 是扫描完 `scanned` 之后才跑的，且只把行改成空格、不重算 `inFence`。CommonMark 中 HTML 注释块里的三反引号不是围栏。于是 `<!--\n```\n-->` 让后续所有行都被标成 `inFence: true`，所有调用方（links、memo-gate、citations、deliverable-contract）集体跳过。

## 复现
1. 在任意交付 Markdown 中插入三行 `<!--`、三反引号、`-->`。
2. 在注释后写 `[broken](missing.md)` 与 `TBD`（或完整 memo 的其余四节）。
3. `checkRelativeLinks(text, dir)` → `problems: []`；`checkDecisionMemo(memo)` → 只剩 `事实` 且 `placeholders: []`。
4. 或直接跑 `probe-batch.mts`（见上）。

## 修复方案（候选，未选定）
- 方案 A（推荐）：让 `scanMarkdownLines` 在逐行状态机里同时维护 `htmlComment` 状态（遇到未闭合 `<!--` 进入注释态，`-->` 退出；注释态内不识别围栏），并让注释剥离复用同一状态。代价：需合并两次扫描，补齐 inline code 内 `<!--` 的测试。
- 方案 B：先对原始文本做「保行号」的注释掩码，再对掩码文本跑 `scanMarkdownLines`；`inFence` 以掩码后结果为准。代价：两遍扫描 + 行号/列号偏移要保持；未闭合 `<!--` 与 inline code 内 `<!--` 要沿用 BUG-987 语义。
- 方案 C：只在 `checkRelativeLinks`/`checkDecisionMemo` 入口先 mask 注释再调用现有扫描器。代价：citations、deliverable-contract 仍各自漏，属局部补丁，不推荐。

## 修好定义
- 值域：`<!--\n```\n-->` 后坏链在第 4 行报 missing、memo 五节与 TBD 恢复；inline-code 里的 `<!--` 不吞注释/链接。`tests/core/markdown-scan-invariants.spec.ts` 的「keeps the comment-contained fence marker out of fence state ...」与「does not let an inline-code `<!--` swallow ...」覆盖。
- 表示：`scanMarkdownLines` 同时维护 `inComment`（注释内不识别围栏）；`stripHtmlCommentsFromLines` 复用 `content`。
- 时序：不适用（静态扫描）。
- 相反证据：BUG-980/987 只处理缩进围栏与单行注释；没有断言注释内围栏应开启围栏。
- 升维：Markdown 块状态必须是一个状态机（fence + comment + container），单状态扫描必然漏。
- L1重构：`markdown-scan.ts` 改为行级块状态机，comment/fence/container 状态统一维护。
