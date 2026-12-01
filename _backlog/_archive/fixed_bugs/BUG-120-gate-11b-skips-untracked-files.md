---
status: 已修
severity: P2
opened: 2026-12-01
---

# BUG-120：gate 11b 只扫已跟踪文件——新文件在 `git add` 之前对它完全隐形

> 严重级别：P2（门禁有效性）｜发现：2026-12-01（自主审计 + 用本轮新建 note 实测）｜状态：已修（授权：user 2026-12-01「把所有的bug都要修好」｜审查：agent — 探针 + vitest + 全门禁 ｜ 去向：none）

`pnpm check` 全绿 → `git add` → commit，是 [AGENTS.md](../../AGENTS.md) 认可的收尾序列。但 gate 11b 的取样来自 `git ls-files`，**新文件在入索引前根本没被看过**；等它被看过时，人已经决定要提交了。仓库又没有 pre-commit 兜底。

## 现象与现场证据

用本轮新建的 `notes/implemented/process/2026-12-01-cross-repo-audit-workspace-root.md`（正文含 `/Users/...` 绝对路径）实测：

| 状态 | `node checks/verify/run.mjs --fast` |
|---|---|
| 未跟踪 | `RC=0`，`ok gate 11` |
| `git add` 之后 | `RC=1`，gate 11 报该文件 embed 了 home 路径 |

同一文件、同一内容，只因是否入索引而结论相反。

兜底情况：`.git/hooks/` 无非 sample 钩子、`package.json` 无 `precommit` 脚本、无 husky / lint-staged / simple-git-hooks、`core.hooksPath` 未设置。

## 根因（读码确认）

[`checks/verify/run.mjs:206`](../../checks/verify/run.mjs#L206)：

```js
const tracked = execFileSync('git', ['ls-files'], …)
const pathScanFiles = tracked.filter(…)
```

取样集合是索引内容，不是工作树内容。于是"跑 verify 时绿、提交后变红"是可达的。

## 复现

1. 新建一个含 `/Users/<name>/…` 的 markdown（未 `git add`）；
2. `node checks/verify/run.mjs --fast` → `ok gate 11`；
3. `git add <该文件>` 后再跑 → gate 11 红，指同一路径。

## 修复方案（候选，未选定）

1. 取样改为"索引 ∪ 工作树"——`git ls-files -co --exclude-standard` 或在 `ls-files` 之外并上 `git status --porcelain` 的新增项；
2. 或加 pre-commit 钩子跑 `pnpm verify:fast`（代价是提交变慢，且钩子需 `core.hooksPath` 安装）；
3. 或两者：取样修正 + 钩子兜底。

选 1 需同步考虑未跟踪但被忽略的路径（`runtime/`、`lib/`）不得进入扫描，否则会误红。

## 修好定义

- `pnpm probe:gates` 中 `gate-11-未跟踪文件里的本机路径` 由 `expect: 'miss'` 升为 `'catch'`；
- `tests/checks/gate-sampling.test.mjs` 通过（它端到端跑探针表）；
- `pnpm verify` 全绿。

## 修复结论

取样改为 `git ls-files --cached --others --exclude-standard`（索引 ∪ 未跟踪、排除 ignored）。
实测：新建一个含 host 绝对路径的未跟踪 md，`verify` 现在直接红，不再等到 `git add`。
