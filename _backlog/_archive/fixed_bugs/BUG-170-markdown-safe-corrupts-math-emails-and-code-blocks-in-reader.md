---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-170：`MarkdownSafe` 交付物阅读器静默篡改财务不等式（`0 < margin && margin > 0.15` → `0 0.15`）、邮箱与代码块内 `on*=` 标识符（`const one = 1` → `const  1`）

> 严重级别：P1（正式交付阅读器静默删改财务数字条件与代码内容，直接误导决策）｜发现：2026-12-02（RE-03 探索式测试 E4 实跑探针 + 真浏览器阅读器确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
右栏 `SourceLinkedReader` 使用 `MarkdownSafe` 渲染正式交付物。实测表明 `MarkdownSafe` 在解析 Markdown 块结构（含代码块）之前先对全文跑粗粒度正则清洗，将合法财务不等式、尖括号邮箱、占位提示、泛型语法以及任意以 `on` 开头后接 `=` 的代码标识符全部静默删除，把 `0 < margin && margin > 0.15` 篡改为 `0  0.15`；此外对未闭合 `<` 存在平方级回溯卡顿。

## 现象与现场证据

1. 运行 `node --import tsx/esm runtime/tmp/explore/e4-webui-cdp/probe-markdown-safe.mjs` 实测输出：
   - 财务不等式：`利润率满足 0 < margin && margin > 0.15 时触发分红` → 渲染为 **`利润率满足 0  0.15 时触发分红`**；
   - 邮箱：`联系财务负责人 <cfo@example.com> 确认打款` → 渲染为 **`联系财务负责人  确认打款`**；
   - 中文尖括号：`请在 <项目名称> 栏填写最终版本` → 渲染为 **`请在  栏填写最终版本`**；
   - 代码块内泛型与标识符：
     ```ts
     const map = new Map<string, number>()
     const one = 1
     const online = true
     ```
     → 渲染为 `const map = new Map()` / `const  1` / `const  true`；
   - 性能回溯：5,000 个连续未闭合 `<` 耗时 **122.22 ms**（三遍 `/<[^>]+>/gu` 平方回溯，50K 字符将冻结 UI 线程 >20s）。
2. 真浏览器右栏 `SourceLinkedReader` 实测（`live-e4-walk-v3.mjs` Probe C，截图 `runtime/tmp/explore/e4-webui-cdp/shots-v3/03-reader-markdown-safe.png`）同样复现上述全文篡改。

## 根因（读码确认）

- [markdown-safe.ts:7-18, 52](../../packages/dsh-smart-assistant/src/client/hub/markdown-safe.ts#L7-L18)：`MarkdownSafe` 在切分代码块之前对整篇原文运行 3 遍 `stripUnsafeHtml`：
  - 第 13 行 `.replace(/<[^>]+>/gu, '')` 贪婪删除任意 `<` 与 `>` 之间的全部文本（误伤不等式、邮箱、泛型与中文占位符，并造成未闭合 `<` 平方回溯）；
  - 第 14 行 `.replace(/\bon[a-z]+\s*=/giu, '')` 误删所有以 `on` 开头后跟 `=` 的正常英文词（`one =`、`online =`、`only =`、`once =`）；
- 而 `MarkdownSafe` 本身全程只使用 React `createElement` 纯文本子节点渲染（零 `dangerouslySetInnerHTML`、零 `<a href>`），React 已在 DOM 层彻底转义 HTML，无需用破坏正文的正则删改文本节点。

## 复现

1. 运行 `node --import tsx/esm runtime/tmp/explore/e4-webui-cdp/probe-markdown-safe.mjs`，观察 `Legitimate Markdown / Code Corruption probes` 与 `ReDoS / Performance probes`。
2. 在交付物 `README.md` 写入 `利润率满足 0 < margin && margin > 0.15` 与含 `const one = 1` 的代码块，在右栏「溯源阅读」打开即可目见被篡改正文。

## 修复方案（选定）

- **方案 A（推荐：精准标签正则 + 豁免代码块/行内代码）**：在 `MarkdownSafe` 中绝不对 fenced code block 与 inline code 运行 HTML 剥离；将 `stripUnsafeHtml` 收紧为只剥离真实 HTML 标签（`/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*)?\/?>/gu`，避免 `<` 后接空白/数字/中文/邮箱与回溯），且事件属性剥离仅作用于 HTML 标签内部，不再误伤正文/代码中的 `one = 1`。优点：兼容现有 `stripUnsafeHtml` 单测契约并彻底消灭数据篡改与回溯卡顿。
- **方案 B（渲染层依赖 React 纯文本转义，剥离函数仅限遗留单测）**：`MarkdownSafe` 直接将原始 Markdown 作为 React 文本子节点渲染（天然零 XSS 且 100% 文本保真）。缺点：若正文刻意写入 `<script>` 等字面标签将以纯文本形式原样展示而非隐去，需同步调整既有 `reader-and-markdown.spec.ts` 预期。

## 修好定义

1. 渲染只清理「看起来像 HTML 标签」的片段（真实标签名/属性形态），不再把 `a < b`、`a<b@corp.com>`、`<你的名字>` 当标签删掉。
2. 不再对裸 `on\w+=` 做全局删除（`one =` / `online =` 保留）；事件处理器随标签一起消失。
3. React 纯文本子节点仍是唯一渲染路径（无 `dangerouslySetInnerHTML`、无 `href`）。
4. 代码块内容原样保留。
5. 测试：`tests/client/reader-and-markdown.spec.ts` 的 XSS 用例保持绿，并新增数学/邮箱/占位符/`on…=` 保留断言。

## 验收证据

- 代码：`stripUnsafeHtml` 从「三遍贪婪 `<[^>]+>` + 裸 `on\w+=`」改为：去 `<script>/<style>` 块、去真实危险标签（img/svg/iframe/…）、去形态完整的普通标签、去 `javascript:`；只跑一遍。
- 单测：`tests/client/reader-and-markdown.spec.ts` 4 条（含新增 BUG-170 保留用例）。
