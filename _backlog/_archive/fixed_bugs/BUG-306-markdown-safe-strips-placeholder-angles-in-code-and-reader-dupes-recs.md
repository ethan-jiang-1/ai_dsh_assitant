---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-306：`MarkdownSafe` 跨代码块裸删 `<slug>`/`Array<string>` 尖括号内容；结论无列表时 `fallbackMarkdown` 重复渲染「建议」章节

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（纯 React 文本渲染器对全文本预处理 `<[a-z]...>` 破坏技术/模板占位符；当报告结论写段落而建议写列表时右栏显示两遍相同建议；`LOCAL_RE` 问题另见 `BUG-356`）｜发现：2026-12-04（源码深度审计（`markdown-safe.ts`、`reader-model.ts`））｜状态：排查中

## 现象与现场证据

1. [markdown-safe.ts](../../../packages/dsh-smart-assistant/src/client/hub/markdown-safe.ts#L17) `stripUnsafeHtml` 在切分代码块之前运行 `replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/giu, '')`，删掉 `` `deliverables/<slug>/` ``、`<deskDir>`、`Array<string>` 等全部合法占位与泛型。
2. [reader-model.ts](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts#L102) 若 `facts.length === 0`（如结论是自然段而 `recommendations` 已抽出列表），`fallbackMarkdown` 回落为整份 `primaryContent`，与 `SourceLinkedReader` 的 `recommendations` 区重复渲染同一节。

## 根因（读码确认）

- 纯文本节点转义环境下仍执行过度侵入式 HTML 正则且未跳过反引号/围栏；`fallbackMarkdown` 与抽取节互斥判断只盯 `facts.length`。

## 复现

1. 在阅读器打开含 `` `<deskDir>/deliverables/<slug>` `` 或 `Map<string, number>` 的文件：`<deskDir>`、`string, number` 或 `<slug>` 被整块吞没。
2. 交付写 `## 核心结论\n一段总结。\n\n## 建议\n- 推进方案 A`：右栏出现两次「推进方案 A」。

## 修复方案（候选，未选定）

- **方案 A**：仅对围栏代码块与行内反引号之外的文本剥离真危标签（或仅保留去 `script`/`style`/`javascript:` 协议防线，其余交 React 文本转义自然原样呈现）；当 `assumptions.length > 0 || recommendations.length > 0` 但 `facts.length === 0` 时仅将 `extraMarkdown` 给 `MarkdownSafe` 而非整篇 `primaryContent`。
- **方案 B**：保持当前标签黑名单，仅豁免反引号和围栏内部（代价：未加反引号的泛型 `<T>` 仍可能受影响）。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
