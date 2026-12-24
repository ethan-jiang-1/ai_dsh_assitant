---
status: 排查中
severity: P1
opened: 2026-12-25
source: gate
classes: [M1, M9]
---

# BUG-1017：CI 首次推送新分支时 commit-evidence 只检查 `HEAD~1..HEAD`，同批更早提交不查

> 严重级别：P1（CI 是 pre-push 的不可 `--no-verify` 兜底；新分支首推 `before` 为全零时只验最后一个 commit，多提交首推的前面提交可绕过 trailer 检查）｜发现：2026-12-25（Round-8 对抗审计 · r8-gate-meta）｜状态：排查中

## 抓法
按 `.github/workflows/ci.yml:97-106` 的 shell 逻辑用环境变量模拟（`PR_BASE_SHA=''`、`PUSH_BEFORE_SHA=000…`）算 range；`git rev-list --reverse --no-merges "$range" | wc -l` → 1。对照 pre-push hook 对新分支查全量（`tools/maintenance/install-hooks.ts:270-281`）。

## 现象与现场证据
- `.github/workflows/ci.yml`：

  ```sh
  if [ -n "${PR_BASE_SHA}" ] && [ "${PR_BASE_SHA}" != "${zero_sha}" ]; then
    range="${PR_BASE_SHA}..HEAD"
  elif [ -n "${PUSH_BEFORE_SHA}" ] && [ "${PUSH_BEFORE_SHA}" != "${zero_sha}" ]; then
    range="${PUSH_BEFORE_SHA}..HEAD"
  else
    range="HEAD~1..HEAD"
  fi
  git rev-list --reverse --no-merges "${range}" | node tools/maintenance/commit-evidence-cli.ts
  ```

- 模拟结果：`PR_BASE_SHA='' PUSH_BEFORE_SHA='0000…0000'` → `range=HEAD~1..HEAD` → `git rev-list --reverse --no-merges "$range" | wc -l` → `1`。HEAD 的完整历史有 615 个 commit（`git rev-list --reverse HEAD | wc -l` = 615）。
- GitHub 在新分支首推时 `github.event.before` 是 all-zero；此时 PR_BASE_SHA 也为空，走 else。

## 根因（读码确认）
workflow 只在 PR / 已有 before 时用区间；没有 `before=000…` 的 `merge-base` 兜底。新分支首推落到 `HEAD~1..HEAD`，只验最后一个 commit。pre-push 对新分支用 `git rev-list $local_sha` 查全量，所以只有绕过或未装本地 hook 时才落到 CI 洞——正是 CI 兜底最该兜的场景。

## 复现
1. 在本地模拟 `PUSH_BEFORE_SHA=000…` 跑 workflow 那段 shell → range 变成 `HEAD~1..HEAD`。
2. 构造一个 `feat/x` 分支，含 2 个 commit：较早一个改高危面不带 `Adversarial-Review:`，最后一个只改 docs；首推该分支 → CI 只查最后一个 → 绿。
3. 对照 pre-push hook 新分支查 `git rev-list $local_sha` 全量（实测 615 个 commit 全查 0 bad）。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`else` 分支改成与默认分支的 merge-base：`range="$(git merge-base origin/${{ github.event.repository.default_branch }} HEAD)..HEAD"`（`fetch-depth: 0` 已拉全量）；`workflow_dispatch` 同理。代价：1 行；需确认表达式在 push/PR 事件都可用。
- 方案 B：新分支首推时退回全量 `git rev-list HEAD`（老提交由 2026-12-24 水位线豁免；实测当前 615 个 commit 全查 0 bad）。代价：每首推多跑 ~600 次 `git show`。
- 方案 C：在 CI 里用 `git rev-list --max-parents=0 HEAD..HEAD` 或取远端已有分支的 merge-base 作为基线。代价：中等，需处理无共同祖先/浅克隆。
