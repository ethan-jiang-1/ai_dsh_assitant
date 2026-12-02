---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-141：`checkRelativeLinks` 遇含字面量 `%` 文件名抛未捕获 `URIError` 崩溃、URL 编码中文路径误报断链，且误检代码块内示例链接

> 严重级别：P1（工具运行期崩溃与合法交付断链误报）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
在真实业务交付中，文件名包含百分比符号（如 `100%_budget.md`、`50%折扣测算.md`）或 Markdown 编辑器自动写入 URL 编码中文路径（`%E6%8A%A5%E5%91%8A.md`）十分常见。实测表明 `checkRelativeLinks` 遇到字面量 `%` 会直接抛出未捕获 `URIError` 令整次 `verify_deliverable` 崩溃，遇到 URL 编码中文路径、带 `?query` 相对链接或代码块内示例链接全部误报断链，同时对 `../../etc/hosts` 越界相对链接未做目录边界校验。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-02-memo-links-citations-freshness.ts` 实测 `checkRelativeLinks`：

1. **字面量 `%` 文件名直接崩溃**：目录存在 `100%_budget.md`，正文写 `[100%预算](100%_budget.md)` → 抛出未捕获 `URIError: URI malformed at decodeURIComponent (packages/cabinet-core/src/verify/links.ts:56:43)`。
2. **URL 编码中文文件名误报断链**：目录存在 `报告.md`，正文写 `[报告](%E6%8A%A5%E5%91%8A.md)` → 返回 `{ line: 1, label: '报告', target: '%E6%8A%A5%E5%91%8A.md', reason: 'missing' }`。
3. **代码块内示例链接误报**：正文含围栏代码块内 `[示例](does-not-exist.md)` → 返回 `{ line: 2, label: '示例', target: 'does-not-exist.md', reason: 'missing' }`。
4. **带 `?query` 相对链接误报 & 目录穿越未拦截**：`[概览](01-overview.md?v=1)` 报 `missing`；而 `[hosts](../../../../../../../../../../etc/hosts)` 返回 `{ problems: [] }`。

## 根因（读码确认）

1. [links.ts:48-54](../../packages/cabinet-core/src/verify/links.ts#L48-L54)：仅用 `.split('#')[0]` 去锚点，未去 `?query`，也未先做安全 URL 解码即直接 `resolve(baseDir, target)` + `existsSync(resolved)`，且未校验解析结果位于 `baseDir` 边界内。
2. [links.ts:56](../../packages/cabinet-core/src/verify/links.ts#L56)：`decodeURIComponent(basename(target))` 无 `try/catch` 保护，凡文件名含非合法 `%XX` 序列即抛出 `URIError`。
3. [links.ts:44-61](../../packages/cabinet-core/src/verify/links.ts#L44-L61)：逐行扫描未维护 fenced code block 状态，也未剥离 inline code。

## 复现

1. 在临时交付目录创建 `100%_budget.md` 与 `报告.md`。
2. 调用 `checkRelativeLinks('[报告](%E6%8A%A5%E5%91%8A.md)', dir)` → 观察误报 `missing`。
3. 调用 `checkRelativeLinks('[100%预算](100%_budget.md)', dir)` → 观察直接抛出未捕获 `URIError: URI malformed`（或直接运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-02-memo-links-citations-freshness.ts`）。

## 修复方案（选定）

- **方案 A（推荐）**：在 `checkRelativeLinks` 中（1）维护 fenced code block 状态并跳过 inline code；（2）先剥离 `#anchor` 与 `?query`，通过 `safeDecodeURIComponent`（失败回退原值）按解码路径与原始路径依次校验存在性；（3）用 `resolveCanonicalSync` + `isInsideDir` 强制相对链接不得越出 `baseDir`（越界报问题而非静默放行）。代价：需补齐上述四类单测。
- **方案 B（最小止血）**：仅把 `decodeURIComponent` 包进 `safeDecodeURIComponent` 并优先尝试解码路径。优点：改动极小；代价：代码块误报、`?query` 与越界相对链接仍未解决。

## 修好定义

1. 文件名含字面 `%` 时不再抛 `URIError`（解码失败原样使用）。
2. URL 编码的中文路径按解码后的真实文件解析；`?query` 与 `#anchor` 一并剥除。
3. 解析结果必须落在交付目录内，越界链接按断链报告。
4. fenced code block 与行内 code 内的示例链接不参与检查。
5. 测试：`100% 进展.md`、`%E6%96%B9%E6%A1%88.md` 命中；`../../etc/passwd` 报断链；代码块示例被忽略。

## 验收证据

- 代码：`checkRelativeLinks` 用 `safeDecode`（`try/catch`）解析目标、剥 `#`/`?`、要求解析结果落在交付目录内；fenced code 与行内 code 在扫描前剥离。
- 单测：`tests/core/verify-gates.spec.ts` 断言 `100% 进展.md` 与 `%E6%96%B9%E6%A1%88.md` 命中、`../../etc/passwd` 报 `missing`、代码块示例不在结果里。
