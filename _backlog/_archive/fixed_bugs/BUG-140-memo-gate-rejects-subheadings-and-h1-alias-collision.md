---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-140：决策备忘结构门将带子标题的合法章节及 H1 标题命中别名的正文误判为「空节/缺失」，且未跳过 Markdown 代码块

> 严重级别：P1（核验门禁高频假阴性误杀）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
高管决策备忘最常见的 Markdown 结构是在 `## 1. 事实` / `## 3. 备选方案` 下面直接分写 `### 1.1 …` / `### 方案 A：…`，或在 `# 推荐方案：…` 主标题中出现章节别名词。`checkDecisionMemo` 会将这类完全合规的文档误判为缺节，同时把 Markdown 代码块里的注释误当成章节标题或占位符。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-02-memo-links-citations-freshness.ts` 实测 `checkDecisionMemo`：

1. **带子标题的合法五节备忘被误判缺 3 节**：
   - 文档包含 `## 1. 事实\n### 1.1 营收事实\n...`、`## 2. 假设\n### 2.1 增长假设\n...`、`## 3. 备选方案\n### 方案 A：自建团队\n...`；
   - 实际输出：`sectionsFound: [ 'Recommendation', 'Open questions' ]`，`missing: [ 'Facts', 'Assumptions', 'Options' ]`。
2. **H1 主标题命中别名遮蔽后文真实章节**：
   - 文档以 `# 推荐方案：Q4 采购策略` 开头，后文有完整的 `## 建议\n选方案 A，理由充分。`；
   - 实际输出：`missing: [ 'Recommendation' ]`。
3. **Markdown fenced code block 内注释被误当标题与 backfill**：
   - 代码块内写入 `# Assumptions` 与 `# TODO: example code comment`；
   - 实际输出：`headings` 包含 `"Assumptions"` 与 `"TODO: example code comment"`，`backfills` 报第 8 行命中 `TODO`。

## 根因（读码确认）

1. [memo-gate.ts:136-145](../../packages/cabinet-core/src/verify/memo-gate.ts#L136-L145)：每个节仅用 `headingLines.find(...)` 取**第一个**命中别名的标题（不跳过 H1 主标题，也不回退检查后续命中标题），且正文检测循环在 [memo-gate.ts:141](../../packages/cabinet-core/src/verify/memo-gate.ts#L141) 用 `if (/^#{1,6}\s+/u.test(candidate)) break` 一遇任意层级标题（含更深一级的 `###` 子标题）就立刻跳出，直接将 `## 备选方案` 下接 `### 方案 A` 判为空节。
2. [memo-gate.ts:130-158](../../packages/cabinet-core/src/verify/memo-gate.ts#L130-L158)：标题扫描与占位符扫描均未跟踪 fenced code block（```` ``` ```` / `~~~`）状态。

## 复现

1. 撰写包含完整五节的中文备忘，在 `## 3. 备选方案` 下一行直接写 `### 方案 A：自建` 及正文内容。
2. 对该正文调用 `checkDecisionMemo(text)`（或运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-02-memo-links-citations-freshness.ts`）。
3. 观察 `Facts` / `Assumptions` / `Options` 被判缺失；主标题 `# 推荐方案：…` 导致 `Recommendation` 被判缺失；代码块注释被记入 `headings` 与 `backfills`。

## 修复方案（选定）

- **方案 A（推荐）**：扫描行时维护 fenced code block 状态（忽略代码块内的 `#` 标题与占位符）；记录每个标题的层级 `level (1..6)`；检查某节是否非空时遍历所有命中该节的候选标题（优先 `level >= 2`），只要在遇到**同级或更高级**标题（`nextLevel <= heading.level`）之前出现任意非空正文行（允许跨过 `nextLevel > heading.level` 的子标题）即判该节存在且非空。代价：需补齐子标题、H1 遮蔽与代码块单测。
- **方案 B（最小改动）**：仅修复 `break` 层级判断与多候选标题遍历，暂不解析代码块状态。代价：含代码或命令行示例的备忘仍会触发代码块注释误报。

## 修好定义

1. 小节正文允许以更深层子标题开头（`## 备选方案` → `### 方案 A` 不再判空）。
2. H1 文档主标题即使命中别名也不当作小节；同名别名的后续命中仍会被检查。
3. fenced code block 内的标题与占位符不参与判定。
4. 测试：带 `### 方案 A` 的完整备忘判为齐全；代码块里的「todo」不算占位。

## 验收证据

- 代码：`checkDecisionMemo` 计算每行标题层级；小节正文遇到「更深或同级标题」才结束，H1 不参与别名匹配，别名命中全部遍历；fenced code 行在标题扫描与占位符扫描中一并跳过。
- 单测：`tests/core/verify-gates.spec.ts` 的备忘含 `## 备选方案` → `### 方案 A`，判 `Options` 齐全且无误报占位；代码块内的示例标题不参与。
