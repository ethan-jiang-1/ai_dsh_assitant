---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-987：`checkRelativeLinks`、`citationsFromRecord` 与 `checkCitations` 存在 5 处 Markdown 链接 ParseGap

> 严重级别：P1（`file://`、绝对路径、引用式链接、行内代码与 HTML 注释导致断链/伪引用假绿或误报）｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Verify/Links）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（bcc67cdc）检出 7 项问题并已全部原地修绿（135/135 + tsc）｜去向：none

## 抓法
差分 Markdown 模糊探测 + `pnpm exec tsx -e` 探针 `PROBE K` & `PROBE R`。

## 现象与现场证据
- `checkRelativeLinks("[a](/etc/passwd) [b](file:///etc/passwd) [c](/no/such/file.md)", root)` → `{ problems: [] }`。
- `citationsFromRecord("## 证据\n详见 [报告](missing.md) 了解详情。\n")` → `[]`（段落内链接完全忽略）。
- `citationsFromRecord("## 证据\n- [Claim][ref]\n\n[ref]: missing.md\n")` → `[{ target: '[Claim][ref]' }]`（未解引用定义）；`checkRelativeLinks` 亦完全忽略引用式链接。
- `citationsFromRecord("## 证据\n- Example: `[fake](missing.md)`\n")` 与 `<!-- [fake2](missing2.md) -->` 仍被提取为真实引用。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/verify/links.ts:26-27,54` 与 `citations.ts:355,429-445` 各自手写 Ad-hoc 正则而未共享公共 CommonMark 链接/注释/行内代码剥离器，且 `EXTERNAL_TARGET_RE` 把 `file:` 与 `/` 绝对路径一并当外链跳过。

## 复现
1. 调 `checkRelativeLinks('[a](/etc/passwd) [b](file:///etc/passwd)', root)` → 零问题。
2. 调 `citationsFromRecord('## 证据\n详见 [报告](missing.md) 了解详情。\n')` → `[]`。
3. 调 `citationsFromRecord('## 证据\n- [Claim][ref]\n\n[ref]: missing.md\n')` → 未解析出 `missing.md`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`EXTERNAL_TARGET_RE` 收紧为 `/^(?:https?:|mailto:|#)/iu`，在 `markdown-scan.ts` 提供共享的行内代码/HTML 注释剥离与引用链接解析并供两处复用。（代价：小幅共享提取，一次性闭合 5 处 ParseGap。）
- 方案 B：先最小修复 `links.ts` 放行拦截与 `citations.ts` 注释/行内代码剥离。（代价：改动更小，暂不支持引用式链接。）
## 修好定义
- 值域：`checkRelativeLinks` 拦截 `file:`、`/abs`、`javascript:`、`data:`、`<missing.md>`、`<a(b).md>` 并解析引用式链接；忽略行内代码 `` `<!--` `` 与未闭合 `<!--`；`citationsFromRecord` 保留带链接行/表格里的反引号证据路径（`inbox/q4.csv:L2-L5`）并忽略反引号假链接与未闭合反引号散文（`tests/core/verify-gates.spec.ts` BUG-980/987）。
- 表示：共享 `markdown-scan.ts` helper（`findInlineCodeSpanEnd`、`stripInlineCodeMarkdownLinks`、`stripHtmlCommentsFromLines`、`extractMarkdownLinks`）。
- 时序：不适用（纯静态核验）。
- 相反证据：所有既有 `verify-gates`/`verify-reader`/`round4-r4*` 测试 135/135 全绿。
