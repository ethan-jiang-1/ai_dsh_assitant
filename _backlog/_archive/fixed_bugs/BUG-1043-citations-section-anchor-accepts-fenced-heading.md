---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M6, M8]
---

# BUG-1043：`checkCitations` 的 `#section=` 锚点校验不认围栏——代码块里的标题也能让引用通过（假绿）

> 严重级别：P1（`#section=` 锚点只检查「文档里有一行像标题」；该标题只存在于三反引号代码块中、读者根本跳不到，引用却通过；`checkCitations` 用 raw lines 而链接/引用提取用 `scanMarkdownLines` 的围栏感知）｜发现：2026-12-25（Round-8 对抗审计 · r8-cross-layer-diff）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
构造 `a.md` 只有围栏里的 `## Secret Appendix`，然后 `checkCitations(ws, [{target:'a.md#section=Secret Appendix'}])`。

## 现象与现场证据
```
checkCitations section-only-in-fence -> {"kind":"ok","value":{"checked":1,"problems":[]}}
citationsFromRecord fenced section -> [{"target":"a.md#section=Secret Appendix","claim":"x"}]
```

`a.md` 内容：`# Report\n\n\`\`\`text\n## Secret Appendix\n\`\`\`\n\nProse only.\n`。`citationsFromRecord` 正常抽出引用，`checkCitations` 认为 section 存在。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/verify/citations.ts:204-218` 的 `documentHasSection(lines, section)` 遍历的是 `fs.readText(...).split(/\r?\n/)` 的原始行，没有用 `scanMarkdownLines` 的 `inFence`；而 `citationsFromRecord` / `checkRelativeLinks` 的链接提取已用围栏感知扫描（`:468-476` 就在用 `scanMarkdownLines`）。同一文档两个层对「哪里是标题」判定不同。

## 复现
1. 运行 `pnpm exec tsx runtime/tmp/scratch/round8/r8-cross-layer-diff/probe-more.ts`，看 `checkCitations section-only-in-fence -> {"kind":"ok","value":{"checked":1,"problems":[]}}`。
2. 或直接构造只有围栏标题的 `a.md` 并 `checkCitations(ws, [{target:'a.md#section=Secret Appendix'}])`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`documentHasSection` 改为接受 `scanMarkdownLines` 的结果并跳过 `inFence` 行；在 `checkCitations` 里 `scanMarkdownLines(read.value)` 后传入。代价：小。
- 方案 B：抽出共享的 `markdownHeadings(markdown)`（围栏感知、标题归一化），`checkCitations` 与 `reader-model` 共用。代价：小-中，顺带消除标题归一化的重复。

## 修好定义
- 值域：仅代码块里的 `## Secret Appendix` 现在 `#section=` 返回 `section-not-found`；真实标题仍通过。`tests/core/markdown-scan-invariants.spec.ts` 的「rejects a section anchor that only exists inside a code fence ...」覆盖。
- 表示：`documentHasSection` 改用 `scanMarkdownLines` 的 `inFence` 过滤（`content` 行）；标题归一化不变。
- 时序：不适用（静态扫描）。
- 相反证据：旧 `documentHasSection` 用 raw lines，`citationsFromRecord` 已用围栏感知扫描；无测试要求代码块标题可通过。
- 升维：同一 Markdown 的标题判定必须共享 `scanMarkdownLines`，不能另写 raw 行判断。
- L1重构：`checkCitations` 传入 `scanMarkdownLines` 结果，`documentHasSection` 跳过 inFence。
