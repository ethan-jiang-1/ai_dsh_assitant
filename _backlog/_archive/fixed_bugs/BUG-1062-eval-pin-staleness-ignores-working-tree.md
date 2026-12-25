---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M9]
---

# BUG-1062：eval pin 新鲜度只看 `git diff promptSha..HEAD`（已提交历史），工作区未提交的 prompt/技能改动不触发 pin 过期

> 严重级别：P2（本地开发主循环「改 prompt → 跑 `pnpm eval -- --audit-only`」最常见状态是未提交；pin 新鲜度门完全看不到改动，照常 `ok: true`）｜发现：2026-12-25（Round-8 对抗审计 · r8-toolchain-probes）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
在 scratch 建一个最小 git 仓，提交一版 `personas/general.md` 后再在工作区改它，分别跑「run.ts 会跑的 `promptSha..HEAD`」与「工作区 `promptSha`」两条 diff。

## 现象与现场证据
```
HEAD=128fcfaf...
$ git diff --name-only $SHA..HEAD -- packages/dsh-smart-assistant/personas/
(empty)
$ git diff --name-only $SHA -- packages/dsh-smart-assistant/personas/
packages/dsh-smart-assistant/personas/general.md
$ git status --porcelain
 M packages/dsh-smart-assistant/personas/general.md
```

即：`run.ts` 使用的 `promptSha..HEAD` 返回空 → `changedPromptFilesSincePin=[]` → 不报 stale，即使工作区已改 prompt。

## 根因（读码确认）
`checks/eval/run.ts:86-88` 用 `git diff --name-only ${promptSha}..HEAD -- ...EVAL_PROMPT_WATCH_PATHS`；`collectPinStaleness`（`checks/eval/lib/config-audit.ts:296-339`）只比较两个 commit 的树（`A..B` 对工作区不敏感）；没有 `git status` / `git diff HEAD` / 工作区内容摘要参与。

## 复现
按 `evidence-working-tree.txt` 的命令即可；真实仓里只要不 commit 而改 `packages/.../personas|presets|packs|src/core/brain` 任一文件再跑 `node checks/eval/run.ts --audit-only`，仍是 `ok:true`。

## 修复方案（候选，未选定）
- 方案 A（推荐，小）：把工作区也纳入——同时跑 `git diff --name-only HEAD -- <watch>` 和 `git status --porcelain -- <watch>`；非空即 stale（可用 `--allow-stale-pins` 放行）。代价：几行。
- 方案 B：在 pin 时记录 prompt 面内容摘要（对 watch 路径做 sha256），运行时对工作区重算比对。代价：需要改 pins 形状与 `auditEvalConfigText`。
- 方案 C：把「工作区有未提交改动」本身当作 stale 信号（`git status --porcelain` 非空即 red）。代价：最小，但误伤无关文件的本地改动。

## 修好定义
- 值域：已提交的 `prompt_sha..HEAD` diff 与工作区 `git status --porcelain`（含未跟踪/改名）合并为 `changedPromptFilesSincePin`；任一非空即 stale。手工复现：改 `personas/general.md` 不 commit → 旧逻辑空，新逻辑列出该文件。
- 表示：porcelain 路径取第 3 列之后，`old -> new` 取后者；与 committed diff 去重。
- 时序：commit 前后的本地开发循环都要检出（`git diff A..B` 对工作区不敏感是原缺陷）。
- 相反证据：旧 `collectPinStaleness` 只跑 `git diff promptSha..HEAD`；没有测试断言未提交改动应忽略。
- 升维：Git 的树比较无法看到工作区；需要把 status 视图并入同一 `changedPromptFilesSincePin`。
- L1重构：`collectPinStaleness` 统一合并 committed diff 与工作区 status，stale 判定只消费一个列表。
