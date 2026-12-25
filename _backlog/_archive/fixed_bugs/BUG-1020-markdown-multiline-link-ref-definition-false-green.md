---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M6, M8]
---

# BUG-1020：CommonMark 跨行链接引用定义不被识别，坏引用式链接静默假绿

> 严重级别：P1（`[ref]:` 换行后写目标/标题的合法 CommonMark 引用定义识别不到，`[text][ref]` 指向不存在文件时 `checkRelativeLinks` 返回零问题）｜发现：2026-12-25（Round-8 对抗审计 · r8-verify-roster）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
CommonMark 差分：把合法引用定义拆成两行（`[ref]:` 换行后目标），与单行写法对拍 `checkRelativeLinks`。

## 现象与现场证据
- 输入 `'[text][ref]\n\n[ref]:\n  missing.md\n'`：

  ```
  multiline ref def: {"problems":[]}
  ```

- 同一内容写成单行 `[ref]: missing.md` 时 `checkRelativeLinks` 会报 `{line:1,label:'text',target:'missing.md',reason:'missing'}`。
- blockquote 内的单行定义同样漏：`checkRelativeLinks('[text][ref]\n\n> [ref]: missing.md\n', dir)` → `{"problems":[]}`（`probe-md2.mts`）。

## 根因（读码确认）
`LINK_DEF_RE`（`packages/dsh-smart-assistant/src/core/verify/markdown-scan.ts:213`）用 `$` 与 `[ \t]*` 把目标/标题限定在同一行；`collectMarkdownLinkDefinitions`（:234-250）逐行匹配，没有 CommonMark §4.7 的「冒号后允许至多一个换行再写目标/标题」分支。`extractMarkdownLinks` 查不到 `ref` 就 `continue`（:274-278），于是该引用链接被当作普通文本，零问题。

## 复现
1. 写 `[text][ref]`，定义分两行写 `[ref]:` / `  missing.md`。
2. 调 `checkRelativeLinks` → `{"problems":[]}`。
3. 单行版本对照会报 missing。

## 修复方案（候选，未选定）
- 方案 A（推荐）：按 CommonMark §4.7 实现状态化定义解析：label 后冒号允许至多一个换行，destination 后允许至多一个换行再读 title；把匹配区间消耗掉。代价：中等，需处理 title 的括号/引号三形态与缩进。
- 方案 B：在 `collectMarkdownLinkDefinitions` 入口做最小连接：若当前行匹配 `^\[...\]:[ \t]*$`，把下一行（去最多 3 空格缩进）拼上再匹配，并跳过已消费行。代价：小，但只覆盖「目标另起一行」这一最常见形态。
- 方案 C：换成真正的 CommonMark parser（当前无依赖，需引入或自写）。代价高，但能同时消掉链接提取的一整类 ParseGap。

## 修好定义
- 值域：`[ref]:` 换行后目标/标题（含 blockquote 定义）都被识别，`[text][ref]` 坏链报 missing；单行定义仍识别。`tests/core/markdown-scan-invariants.spec.ts` 的「reads a destination or title that begins on the following line」「resolves a blockquote reference definition ...」覆盖。
- 表示：`parseLinkDefinitionAt` 支持 CommonMark §4.7 的至多一个换行（目标/标题），返回 `consumedLineIndices`；调用方跳过整段定义。
- 时序：不适用（静态扫描）。
- 相反证据：BUG-987 只支持单行引用；既有测试的定义全是单行；新测试保留单行。
- 升维：CommonMark 跨行定义需要状态化解析，不能按单行正则。
- L1重构：`parseLinkDefinitionAt` 统一消费多行定义，`collectMarkdownLinkDefinitions` 与 `extractMarkdownLinks` 共用。
