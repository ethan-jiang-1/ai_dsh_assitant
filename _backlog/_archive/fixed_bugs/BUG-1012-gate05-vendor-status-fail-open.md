---
status: 已修
severity: P1
opened: 2026-12-23
source: gate
---

# BUG-1012：Gate 5a `pinProblems` 在 `vendor/dsh` 的 `git status --porcelain` 失败时 fail-open 视作干净

> 严重级别：P1（若 `git status` 因索引锁或权限错误退出非零（而 `rev-parse`/`describe` 成功），Gate 5a 静默放行未验脏树）｜发现：2026-12-23（Round-7 对抗审计 · Squad 6 · Static Gate）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（46adcf3f）检出 8 项问题并已全部原地修绿（6 套测试 + oxlint 零警告 + v2-gates 60/60）｜去向：none

## 抓法
RE-51 fail-open 审计 + 隔离假仓探针（`checks/gates/vendor-release.ts:80-81`）。

## 现象与现场证据
- 代码：`const status = tryGit(['status', '--porcelain'], vendorDsh) ?? ''`；`problems.push(...vendorStatusProblems(status))`。
- 无 `.git` 假仓探针仅报 HEAD 与 tag 错误，未报任何 status 读取失败错误。

## 根因（读码确认）
空值合并 `?? ''` 把命令失败（`undefined`）等同于干净工作树（`''`）。

## 复现
1. 令 `git -C vendor/dsh status --porcelain` 返回非零退出码（例如模拟锁或权限问题）。
2. 调用 `pinProblems(repoRoot)`，无任何脏树/状态未知错误输出。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`status === undefined` 时显式 push 失败原因拒判干净。（代价：3 行改动，纯 fail-closed。）
- 方案 B：保留 stderr 诊断输出方便运维定位。（代价：排查信息更完整。）

## 修好定义
- 值域：`vendor/dsh` 的 `git status --porcelain` 失败（如损坏 gitdir 文件）时 Gate 5a fail-closed 报错而非视作干净（`tests/checks/v2-gates.test.ts` BUG-1012）。
- 表示：显式检查子进程返回码与错误状态，非零即上报问题。
- 时序：不适用（静态门禁检查）。
- 相反证据：正常只读 submodule 仓保持通过。
