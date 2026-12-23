---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-1004：`reader-model.ts` 把 `javascript:`/`data:`/`vbscript:`/`file:` 当作本地引用提取，且忽略 `~~~` 波浪号围栏

> 严重级别：P1（RE-31 ParseGap：非本地 scheme 被剥离正文并送往 `/api/cabinet.source`；`~~~` 围栏内伪标题/条款被提升为正式 Facts/Assumptions）｜发现：2026-12-23（Round-7 对抗审计 · Squad 5 · Client/Reader）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（6c9609a4）检出 6 项问题并已全部原地修绿（oxlint 零警告 + build + tsc + 6 文件 63/63）｜去向：none

## 抓法
纯辅助函数探针（`pnpm exec tsx -e` 调用 `parseDeliverableSections`）。

## 现象与现场证据
- 输入含 `[evil](javascript:alert(1))` 与 `~~~\n## Assumptions\n- NOT AN ASSUMPTION\n~~~`：
  - `fact-1`: `{ text: "Margin is 20% evil", citation: "javascript:alert(1)" }`（`extractCitation` 57 行仅跳过 `/^https?:\/\//iu`；因走 `readSource` 而非 `href` 导航故不构成 XSS，但破坏展示并发出非法 API 请求）。
  - `assumptions`: `["NOT AN ASSUMPTION\n~~~"]`（82 行仅匹配 `` /^```/u ``）。

## 根因（读码确认）
不完整的 scheme 排除正则与不完整的 CommonMark 围栏匹配。

## 复现
1. 将含 `[evil](javascript:alert(1))` 或 `~~~` 围栏块的交付物传入 `parseDeliverableSections`。
2. 观察 `citation: "javascript:alert(1)"` 与 `assumptions` 被污染。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`validLocal` 拒绝一切 RFC-3986 scheme 前缀（`^[a-z][a-z0-9+.-]*:` 或 `^//`），并统一按字符+长度（`` ` `` 或 `~` ≥3）跟踪围栏。（代价：零风险，完全对齐 CommonMark。）
- 方案 B：抽共享围栏解析 helper 给 `reader-model.ts`、`markdown-safe.tsx`、`memory-parse.ts` 复用。（代价：彻底根除三处围栏 ParseGap。）

## 修好定义
- 值域：`javascript:`/`data:`/`vbscript:`/`file:` 及任意 RFC-3986 scheme / `//` 协议相对目标均不被当作本地引用提取，4 反引号嵌套围栏与 `~~~` 波浪号围栏均正确跳过（`tests/client/reader-and-markdown.spec.ts` BUG-1004）。
- 表示：裸路径正则扫描前先剥离已拒 markdown 链接目标与残留 scheme/`//` token。
- 时序：不适用（纯引用提取）。
- 相反证据：合法本地相对路径与 `:L<line>` 引用正常提取。
