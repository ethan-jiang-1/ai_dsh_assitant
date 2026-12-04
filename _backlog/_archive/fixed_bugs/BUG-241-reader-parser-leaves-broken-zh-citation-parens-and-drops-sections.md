---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-241：溯源阅读器提取引用后残留空中文括号 `（见 ）。`，且「核心结论」等常见章节标题与行内链接未正确解析

> 状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 当交付物 Markdown 中使用中文格式书写引用，例如 `- A 档收入 100,000 元（见 \`inbox/dirty-q4.csv:L2\`）。` 时，右侧「溯源阅读」提取出 `citation` 芯片后，正文文本留下残缺的 **`（见 ）。`** 随后再拼接引用胶囊：
   - 实测阅读器渲染结果：`补充核算明细 #1：收入与成本差额校验通过（见 ）。inbox/dirty-q4.csv:L2`。
2. 当交付物使用 `## 核心结论` 等未精确包含 `事实`/`假设`/`建议` 字样的标题时，`parseDeliverableSections` 直接忽略该章节全部条目（只有包含 `事实` 的章节被收入，`## 核心结论` 丢失）。
3. 当条目中包含 Markdown 链接 `[参考链接](https://example.com/ref-1)` 时，阅读器将整段原始 `[参考链接](https://example.com/ref-1)` 当作纯文本原样吐出，既未解包也未渲染为可识别元素。

## 复现线索

1. 代码位置：[reader-model.ts](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts#L21-L45) `parseDeliverableSections`：
   - 第 31 行仅识别 `h.includes('事实') || h.includes('fact')` / `假设` / `建议`，遇到 `## 核心结论` 时 `section = undefined`；
   - 第 39 行仅执行 `.replace(/\(\s*\)|\[\s*\]/gu, '')`，无法清理全角中文括号 `（见 ）` / `（来源：）` 及去掉 `citation` 后留下的残余前缀。
2. 隔离 CDP 探针输出（`explore5.mjs`）：
   - `[E5] reader1: { ..., "evBodySample": "事实（点击查看原文出处）事实条款 1：供应链节点 1 费率保持 1.50%，详见 [参考链接](https://example.com/ref-1) 或 。inbox/dirty-q4.csv:L2..." }`
   - `[E5] reader2: { ..., "factSample": "补充核算明细 #1：收入与成本差额校验通过（见 ）。inbox/dirty-q4.csv:L2" }`

## 修复方案（候选，未选定）

- 在 `parseDeliverableSections` 中同步清理空中文括号及尾部空引导词（如 `（见\s*）`、`（来源[：:]?\s*）`、`（\s*）`），将句末引用胶囊放到句号之前或整洁附着。
- 识别常见同义章节（如 `结论` / `核心结论`）或将未被结构化收编的前导章节交由 `MarkdownSafe` 回退显示，而非静默丢弃；对 `[label](https://...)` 链接作安全解包或规范展示。

## 修好定义

- `parseDeliverableSections` 识别「核心结论/结论/摘要/要点/summary/conclusion/key findings」等常见标题（不静默丢弃），提取引用后完整清理残留中英文空引导括号（`（见 ）`、`（来源：）`、`(see )` 等）及多余标点，并安全解包 `[label](url)` 行内链接（`MarkdownSafe` 同样支持规范渲染 `[label](https://...)`）。
- 回归测试证明：含中文 `（见 \`path:L2\`）。`、`## 核心结论` 与 `[参考链接](https://example.com)` 的交付物在阅读器解析与展示无残缺括号、无章节丢失且无原始 Markdown 链接语法泄漏。

## 验收证据

- [reader-model.ts](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts)、[markdown-safe.ts](../../../packages/dsh-smart-assistant/src/client/hub/markdown-safe.ts)、[source-linked-reader.ts](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts) 与 [reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) / `pnpm walk:dirty`：支持常见结论标题别名与 `extraMarkdown` 回退、清理残留中文括号并规范渲染安全 HTTPS 链接。
