---
status: 已修
severity: P2
opened: 2026-12-22
source: toolchain
---

# BUG-867：`backlog:history` 的 slug 查询无围栏：`../../docs/reference/commands` 可读出任意仓内 Markdown

> 严重级别：P2（本地只读 CLI 的 slug 可 `..` 穿越，越出 `_backlog/` 读任意 Markdown；非目录路径还会 uncaught ENOTDIR）｜发现：2026-12-22（Round-5 工具链自测）｜状态：已修 ｜ 审查：agent — tests/checks/round5-s6-toolchain.test.ts 19/19 绿（审计探针红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 工具链自测：对 `normalizeHistoryQuery` 喂 `../../docs/reference/commands`，再调 CLI 与 `lookupBacklogHistory`，看它把 `_backlog/issues/<slug>.md` 拼到哪。

```
node --import tsx/esm runtime/tmp/scratch/round5/toolchain/probe-history-traversal.ts
node --import tsx/esm tools/maintenance/backlog-history.ts ../../docs/reference/commands
```

## 现象与现场证据

```
QUERY "../../docs/reference/commands" parsed= {"kind":"slug","slug":"../../docs/reference/commands"}
  found= true location=working-tree path=_backlog/issues/../../docs/reference/commands.md
  firstLine= "# 全仓命令参考（V2）"
exit=0
```

CLI 打印 `[L0 working-tree] _backlog/issues/../../docs/reference/commands.md` 与文档正文，exit 0；查询 `../../../../../../etc/hosts` 会到达 `listFilesRecursive` 并抛 `ENOTDIR: not a directory`。

- 源码：`tools/maintenance/backlog-history.ts:70` `normalizeHistoryQuery` 对不匹配 token 直接返回 `{kind:'slug', slug: trimmed}`；`:179` `join(dir, `${slug}.md`)`、`:192` research `join(dir, slug)`、`:221-239` 消费，无 containment 校验。
- 合同：`docs/reference/commands.md:71`「按编号/slug 从 L0 工作树或 L2 Git 历史按需还原已出树卡片」；该文件头 `:11-12` 说明只查 `_backlog` 的池子。

## 根因（读码确认）

slug 来源未校验、sink 未做 `resolve` 后 containment（也无 `..` 段拒绝），`_backlog/issues/../../...` 直接落到 `docs/`。

## 复现

1. 仓根跑 `node --import tsx/esm tools/maintenance/backlog-history.ts ../../docs/reference/commands`。
2. 输出 `[L0 working-tree] _backlog/issues/../../docs/reference/commands.md` 并打印正文，exit 0。
3. 期望：slug 只允许 `_backlog/{bugs,issues,research}` 内的条目，`..` 拒绝。

## 修复方案（候选，未选定）

- 方案 A：sink containment——所有候选路径（含 research 目录）`resolve` 后必须在 `backlogRoot` 内，可选 `realpath` 拒符号链。代价：要覆盖两个分支。
- 方案 B：在 `normalizeHistoryQuery` 后拒绝含 `/`、`\`、`..` 段的 slug（普通 slug 限 `^[A-Za-z0-9._-]+$`）。代价：收窄合法 slug 拼写。

## 修好定义

- 值域：`lookupBacklogHistory({query:'../../docs/target'})` → `found:false`（不再读越界文件）；合法 slug 仍 found。`it('BUG-867 值域: slug 穿越被拒')`
- 表示：带 `/`、`\`、`.`/`..` 段的 slug 被拒；合法 slug / `_backlog/issues/<slug>.md` 路径同判可用。`it('BUG-867 表示: 非法 slug 与合法 slug 同判')`
- 时序：合法 BUG 编号与 `--file` 子文件查询行为不变（no regression）。`it('BUG-867 时序: 合法查询仍可还原')`
- 相反证据：`docs/reference/commands.md:71` 的 slug 查询合同（只查 backlog 卡）；既有 normalizeHistoryQuery 测试保留。
