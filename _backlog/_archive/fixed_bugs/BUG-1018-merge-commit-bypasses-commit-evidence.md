---
status: 已修
severity: P1
opened: 2026-12-25
source: gate
classes: [M1, M9]
---

# BUG-1018：merge commit 绕过 commit-evidence——CLI 的 `git show --name-only` 对合并提交返回空文件表，CI 又用 `--no-merges` 跳过

> 严重级别：P1（commit-evidence 的两条入口都对 merge commit 失明：pre-push 把 merge SHA 喂给 CLI 但 `git show --name-only` 默认组合 diff 输出 0 文件；CI 直接 `--no-merges` 过滤）｜发现：2026-12-25（Round-8 对抗审计 · lead）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
在临时 git 仓库里造一个 clean merge：feat 分支修改高危面 `packages/dsh-smart-assistant/src/core/ifc/guard.ts`，main 加别的文件，`git merge --no-ff feat`。对 feat commit 与 merge commit 分别跑 `commit-evidence-cli.ts`，并看 `git show --name-only --pretty=format:` 的文件表。

## 现象与现场证据
临时仓库 `runtime/tmp/scratch/round8/gitmerge` 实测：

```
$ git show --name-only --pretty=format: <merge-sha> | grep -c .
0
$ node tools/maintenance/commit-evidence-cli.ts <feat-sha>
[pre-push] 67ad001d feat: change guard
           touches high-risk surface(s) core-ifc without an `Adversarial-Review: ...` trailer ...
exit=1
$ node tools/maintenance/commit-evidence-cli.ts <merge-sha>
exit=0
```

`git show --stat <merge-sha>` 显示该 merge 确实改了 `guard.ts`（1 file changed）。`tools/maintenance/commit-evidence-cli.ts:18-27` 的 `readCommit` 用 `git show --name-only --pretty=format:`；对 merge commit 它默认是组合 diff，clean merge 输出 0 个文件。`.github/workflows/ci.yml:105` 的 `git rev-list --reverse --no-merges` 又把 merge commit 直接排除在检查之外。pre-push 的 `git rev-list`（`install-hooks.ts:270-281`）不排除 merge。

## 根因（读码确认）
- `readCommit` 没有 `-m`/`--first-parent`/`-c`，也没有用 `git diff-tree -r -m --first-parent <sha>` 取文件表；merge commit 的 `files` 变成 `[]`，于是 `touchedHighRisk`、`touchedSource/touchedTests`、`touchedCodeFiles` 全空。
- CI 的 `--no-merges` 跳过 merge commit；若 merge 里是冲突解决时改的文件（非来自任一父提交的逐条提交），CI 也不会检查。

## 复现
1. 临时 git 仓库：`base` 提交后建 feat 分支改 `packages/dsh-smart-assistant/src/core/ifc/guard.ts` 并提交（不带 trailer）；回 main 改另一个文件并提交；`git merge --no-ff feat -m 'merge feat'`。
2. `git show --name-only --pretty=format: <merge>` → 0 行；`git show --stat <merge>` → 显示 `guard.ts`。
3. `node tools/maintenance/commit-evidence-cli.ts <feat>` → exit 1；`... <merge>` → exit 0。
4. CI 的 `git rev-list --reverse --no-merges HEAD~1..HEAD` 也不含该 merge。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`readCommit` 改用 `git diff-tree --no-commit-id --name-only -r -m --first-parent <sha>`（或 `git show -m --name-only`）；合并提交按第一父对比取文件表。CI 去掉 `--no-merges`，对 merge commit 同样执行。加 merge 提交的负例测试。
- 方案 B：pre-push/CI 都先展开 merge commit 的 first-parent diff 合并进检查集合；或在 CI 里对 merge 的冲突解决文件单独比对。
- 方案 C：只把 CI 的 `--no-merges` 去掉，CLI 仍用 `git show --name-only` → merge 文件表仍空，不解决；需要与 A 同改。

## 修好定义
- 值域：普通 commit（`--first-parent` 无影响）、clean merge（对第一父有文件差异）、带冲突解决的 merge、多父 merge 都按第一父 diff 取文件表；CI 不再 `--no-merges`。临时 git 仓库实测 `git show --first-parent --name-only` 返回 `guard.ts`。
- 表示：merge 的第一父 diff 即本次 merge 引入的改动；不再用默认组合 diff 的空文件表。
- 时序：merge 是提交生命周期的一步；`--first-parent` 让 merge 的引入改动与普通 commit 同等受 trailer 检查，CI 也不再跳过 merge。
- 相反证据：无旧断言要求 `--no-merges`；CI 的 `--no-merges` 与 CLI 的 `git show --name-only` 均没有负例保护。
- 升维：git 命令语义无法由 TS 类型/静态门禁发现，只能把 CLI 与 workflow 的检查面统一。
- L1重构：CLI `readCommit` 统一 `git show --first-parent`，CI 的 rev-list 去掉 `--no-merges`，merge 与普通 commit 同一证据路径。
