---
status: 已修
severity: P2
opened: 2026-12-03
---

# BUG-199：`parseDeliverableSections` 的 `CITATION_RE` 误把邮箱域名与带点技术词（`example.com`、`Node.js`）截作引文并从事实正文抹除

> 严重级别：P2（溯源阅读器正文吞词与引用路径误识别）｜发现：2026-12-03（Charter c4 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`reader-model.ts`](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts#L7) 定义的 `CITATION_RE` 仅匹配任意 `word.alpha` 形式而未要求路径分隔符 `/`、行号锚点 `:L\d+` 或反引号包裹，且第 `31-33` 行用 `unwrapped.replace(citation, '')` 将第一个命中的带点词汇从事实正文中删掉并当作引用文件。当事实句子里出现邮箱（`cfo@example.com`）或带点标识符（`Node.js`）时，即使句末已有真正的 `` (`sources/q3.csv:L14`) ``，也会被前者劫持且正文丢字。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c4/c4-repro.spec.ts`（`Repro 6`）：

```sh
pnpm exec vitest run --config runtime/tmp/explore-c4/vitest.config.ts runtime/tmp/explore-c4/c4-repro.spec.ts
```

输入：
`- **联系确认** cfo@example.com 确认 Q3 营收 1,300 万 (\`sources/q3.csv:L14\`)`
`- **服务组件** Node.js 集群月费 1,200 元 (\`sources/cloud.csv:L5\`)`
结果：`facts[0].citation === 'example.com'`（正文被挖成 `cfo@ 确认...`）、`facts[1].citation === 'Node.js'`（正文被挖成 `集群月费...`）。

## 根因（读码确认）

`packages/dsh-smart-assistant/src/client/home/reader-model.ts:7,31-33` 中 `CITATION_RE` 允许无路径无行号的裸 `word.ext` 匹配正文任意位置，并通过 `.replace(citation, '')` 删除首次命中片段，与 `markdown-safe.ts:33` 要求反引号或路径分隔符/行号锚点的策略不一致。

## 复现

1. 调用 `parseDeliverableSections('## 事实\n- **联系确认** cfo@example.com 确认 Q3 营收 1,300 万 (`sources/q3.csv:L14`)\n- **服务组件** Node.js 集群月费 1,200 元 (`sources/cloud.csv:L5`)')`。
2. 观察 `facts[0].citation` 为 `'example.com'` 且 `facts[0].text` 变为 `'cfo@ 确认 Q3 营收 1,300 万 ()'`；`facts[1].citation` 为 `'Node.js'`。

## 修复方案（候选，未选定）

- **方案 A（对齐 `markdown-safe.ts`：优先反引号包裹或要求路径 `/` 或 `:L\d+`，且排除 `@`/协议前缀）**：
  - 优先提取反引号或括号内含路径/行号锚点的引用，只剥离匹配到的引用外壳而不误删正文中间的域名/品牌名。
  - **代价**：极少数不带反引号、不带目录且不带 `:L\d+` 的根目录裸文件名可能不再自动高亮（仍可在正文点击普通链接）。
- **方案 B（仅从行尾匹配括号/反引号引用）**：
  - **代价**：若事实行不带引用且恰好以 `Node.js` 结尾，仍会误把 `Node.js` 当作文件名。

## 修好定义

1. 事实条正文中包含 `cfo@example.com`、`Node.js`、`next.js`、`example.org` 时不被错抽为引用或删词；
2. 含目录分隔符或 `:L<n>` 的真实工作区引用仍正常高亮抽出。

## 验收证据

- [reader-model.ts](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts): 实现 `extractCitation` 对标 `markdown-safe.ts` 局部路径规则。
- [reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts): 新增 BUG-199 邮箱与带点词保留测试。
