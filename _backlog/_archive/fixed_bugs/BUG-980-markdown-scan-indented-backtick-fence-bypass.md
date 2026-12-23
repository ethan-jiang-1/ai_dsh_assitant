---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-980：`scanMarkdownLines` 将 4 空格缩进反引号误判为围栏起始，静默吞没后续全部核验（死链/占位符/引用）

> 严重级别：P1（在正文插入一行 `    \`\`\`` 即可让 `checkRelativeLinks`、`checkDecisionMemo` 等全部假绿通过）｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Verify/Markdown）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（bcc67cdc）检出 7 项问题并已全部原地修绿（135/135 + tsc）｜去向：none

## 抓法
RE-31 CommonMark ParseGap 审计 + `pnpm exec tsx -e` 探针 `PROBE J`。

## 现象与现场证据
- 输入 `"## 事实\nok\n    ```\n## 假设\nx\n## 备选方案\nx\n## 建议\nx\n## 未决问题\nTBD"`：`checkDecisionMemo` 返回 `headings: ['事实'], placeholders: []`（`TBD` 与 4 个标题全部被标 `inFence: true` 吞掉）。
- `checkRelativeLinks("    ```\n[broken](missing.md)\n", root)` 返回 `{ problems: [] }`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/verify/markdown-scan.ts:17,27` 先执行 `raw.trim()` 再匹配 `FENCE_RE`，违反 CommonMark 围栏最多只允许 3 个前导空格的规则。

## 复现
1. 在 Markdown 文档中段插入一行 `    \`\`\``（4 空格 + 3 反引号），其后放置 `[broken](missing.md)` 或 `TBD`。
2. 运行 `checkRelativeLinks` 或 `checkDecisionMemo`。
3. 观察返回零问题 / 零占位符。

## 修复方案（候选，未选定）
- 方案 A（推荐）：直接对 `raw` 匹配 `/^[ ]{0,3}(`{3,}|~{3,})(.*)$/u`（仍向调用方保留 `trimmed`）。（代价：零副作用，严格对齐 CommonMark。）
- 方案 B：双遍扫描要求围栏必须存在闭合行。（代价：仍偏离 CommonMark 规范。）
## 修好定义
- 值域：4 空格缩进反引号与制表符不开启代码围栏，3 空格仍按 CommonMark 开启（`tests/core/verify-gates.spec.ts` BUG-980/987）。
- 表示：对 `raw` 行匹配 `^[ ]{0,3}` 围栏同时向调用方保留 `trimmed`。
- 时序：不适用（纯文本扫描）。
- 相反证据：对齐 CommonMark §4.5，所有下游核验测试全绿。
