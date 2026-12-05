---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-412：含空格、`%20` 或括号的业务文件引用在「溯源阅读」中被截断成必然 404 或降级为不可点纯文本

> 严重级别：P1（管理者日常真实文件如 `inbox/Q3 Budget 2026.xlsx`、`data/合同(终版).docx` 的溯源引用全部失效，直接破坏核心证据溯源链路）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 业务文档常见含空格、URL 编码 `%20` 或中英文括号的文件名（如 `inbox/Q3 Budget.csv:L5`、`[查看预算](inbox/Q3%20Budget.csv:L5)`、`inbox/合同(终版).docx:L12`）。
- 在右栏「溯源阅读」渲染此类引用时：
  1. 行内反引号引用 `` `inbox/Q3 Budget.csv:L5` `` 的路径匹配在空格处断裂，被截断提取为不存在的 `Budget.csv:L5`，同时事实正文被破坏成残句 `inbox/Q3`，点击后发往 `/api/cabinet.source?target=Budget.csv:L5` 必返 `404 未找到引用的原文文件`。
  2. Markdown 链接 `[查看预算](inbox/Q3%20Budget.csv:L5)` 因 `LOCAL_RE` 拒绝 `%`，被直接剥离链接降级为不可点纯文本 `查看预算`；即便直传 `/api/cabinet.source`，后端也未对文件路径执行 `decodeURIComponent` 仍返 404。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/home/reader-model.ts`](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts) 第 7–13 行：`CITATION_PATH_RE` 与 `CITATION_LINE_RE` 仅允许字符集 `[\p{L}\p{N}_./-]`，排斥空格、括号与 `%`。
- [`packages/dsh-smart-assistant/src/client/hub/markdown-safe.ts`](../../../packages/dsh-smart-assistant/src/client/hub/markdown-safe.ts) 第 25、33–40 行：`LOCAL_RE` 同样仅允许 `[\p{L}\p{N}_./-]+`，遇到含 `%20` 或括号的相对路径即走 `else out.push(lbl)` 剥离链接。
- [`packages/cabinet-core/src/verify/reader.ts`](../../../packages/cabinet-core/src/verify/reader.ts) 第 244–251 行：`readCitedSource` 仅对 `#section` 做了解码（第 231 行），未对 `parsed.file` 做安全 `decodeURIComponent`。

## 复现
1. 在 `<deskDir>/inbox/` 放置文件 `Q3 Budget.csv`（至少 5 行），在交付包 `README.md` 的 `## 事实` 下引用 `` `inbox/Q3 Budget.csv:L5` ``，并在正文写入 `[查看预算](inbox/Q3%20Budget.csv:L5)`。
2. 在右栏「溯源阅读」打开该交付包。
3. 观察：事实条被截碎并显示引用 `Budget.csv:L5`，点击报 `未找到引用的原文文件：Budget.csv:L5`；正文中的 `[查看预算]` 失去点击能力沦为普通文字。

## 修复方案（候选，未选定）
- 方案 A（在反引号与 Markdown 链接目标内放开空格/括号/`%XX` + 后端安全解码）：针对显式定界的反引号引用和 `[label](href)` 目标放宽合法路径字符集（仍禁前导 `/`、禁 `..`、禁首尾空格），并在 `readCitedSource` 执行 `asRelativePath` 越界校验前安全 `decodeURIComponent(parsed.file)`。代价：改动精准，不引入普通正文误匹配。
- 方案 B（抽统一纯核引用解析器由前后端共用）：将引用正则与路径归一化沉入 `cabinet-core` 并由 `tsdown` 内联到客户端，彻底消除 `verify_deliverable`、`reader-model.ts`、`markdown-safe.ts`、`readCitedSource` 四处规则漂移。代价：重构面略大，但长期维护成本最低。

## 修好定义

- 放宽 reader-model 与 MarkdownSafe 定界引文对空格/%20/括号文件路径的匹配，并在后端 readDeliverableSource 安全 decodeURIComponent 后精准定位读出原文。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 4 · Wave 4）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts)、[verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
