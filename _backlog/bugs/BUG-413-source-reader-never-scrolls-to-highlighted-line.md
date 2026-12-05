---
status: 排查中
severity: P1
opened: 2026-12-05
---

# BUG-413：「溯源阅读」点击引用行号（`:L120-L125`）从不自动滚动定位到高亮行，且办公文档行号重复拼接 `L1: L1:`

> 严重级别：P1（右栏「溯源阅读」核心卖点「一键定位原文行号」在超过 20 行的真实文件上失效，用户点击后仍停在顶部核验表与 L1 必须手动翻找，办公文档还出现双重行号乱码）｜发现：2026-12-05（读码确认）｜状态：排查中

## 现象与现场证据
- 在「溯源阅读」点击某条事实引用（例如 `inbox/ledger.csv:L120-L125`）：
  1. 窄屏下切换至「算术表与原文行号」视图时滚条停在最顶部（先是算术复核表、再是完整校验脚本、再是原文 `L1`），目标高亮行 `L120–L125` 完全在视口下方不可见；宽屏双列下右侧栏同样完全不滚动。
  2. 引用 `.xlsx` / `.docx` / `.pptx` / `.pdf` 等文档时，源码行渲染出重复前缀 `L1: L1: ...`、`L2: L2: ...`。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts`](../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts) 第 12、15、35、58–64 行：仅在切换交付物（`[reader.dir, reader.title]`）时把 `bodyRef.current.scrollTop` 归零，当 `reader.sourceLines` / `reader.sourceTitle` 加载完成时，**没有任何将首个 `.dsha-reader-hl` 滚动进视口的 `useEffect` 逻辑**。
- [`packages/cabinet-core/src/verify/reader.ts`](../../packages/cabinet-core/src/verify/reader.ts) 第 276–298 行：普通文本/CSV/Markdown 文件永远从 `L1` 起整篇返回，不围绕高亮行开窗。
- [`packages/cabinet-core/src/verify/document-reader.ts`](../../packages/cabinet-core/src/verify/document-reader.ts) 第 509 行已为办公文档每行前置了 `L${startLine + i}: `，而 `source-linked-reader.ts` 第 61 行又无条件再拼一次 `L${l.lineNo}: `，导致双重 `L1: L1:`。

## 复现
1. 准备一份 150 行的 CSV/Markdown 文件并由交付包引用其 `:L120-L125`（附核验表/脚本），在右栏「溯源阅读」打开该交付包。
2. 点击该条事实按钮（`dsha-reader-fact-...`）。
3. 观察：右栏顶部仍停在算术复核表与 `L1`，未滚动至 `L120-L125`；若引用对象为 `.xlsx`/`.docx`/`.pdf`，原文每行显示为 `L1: L1: ...`。

## 修复方案（候选，未选定）
- 方案 A（渲染高亮后自动 `scrollIntoView` + 去除办公文档重复行号前缀）：在 `SourceLinkedReader` 增加监听 `[reader.sourceTitle, reader.sourceLines, pane]` 的 `useEffect`，自动定位首个 `.dsha-reader-hl`（回退定位 `[data-testid="dsha-reader-src-label"]`）执行 `scrollIntoView({ block: 'center' })`；同时在 `readCitedSource` 或 `document-reader.ts` 去除重复的 `L<n>: ` 前缀。代价：极小改动立即修复体验，超大文本文件仍全量渲染。
- 方案 B（在方案 A 基础上为大文本/CSV 同样增加围绕高亮行的 `±100` 行窗口切片）：减小大文件 DOM 体积并秒开定位。代价：需保留真实 `startLine` 并在界面提示已截窗/支持展开全文。
