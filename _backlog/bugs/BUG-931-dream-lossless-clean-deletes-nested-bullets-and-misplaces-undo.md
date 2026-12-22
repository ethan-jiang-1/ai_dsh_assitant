---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-931：computeDeterministicLosslessClean 静默删除不同父节点/章节或大小写不同的 bullet 且 Undo 错放文末

> 严重级别：P1（静默丢记忆 / 往返不可逆）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

## 抓法
读码审计 `src/core/dream/clean-and-patch.ts:88-96,248-250` 并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `clean-and-patch.ts:88-96` 对全局扁平行做 `normalizeBulletForComparison(trimmed).toLowerCase()` 去重，忽略了缩进父节点与所属章节标题。
- 实跑探针输出：`P_CLEAN: {"changed":true,"nextText":"- **Project A**\n  - Budget: 10k\n- **Project B**\n"}`（Project B 的预算行被无确认静默删除）。
- 撤回路径 `applyInverseLinePatch`（`:250`）将恢复行直接追加至 EOF，放错章节。

## 根因（读码确认）
- 将层次化 Markdown 错误视作无序扁平集合，且行级逆补丁未保留原位置锚点。

## 复现
1. 调用 `computeDeterministicLosslessClean("shared/MEMORY.md", "- **Project A**\n  - Budget: 10k\n- **Project B**\n  - Budget: 10k\n")`。
2. 确认返回结果中 Project B 下的 `  - Budget: 10k` 已被删除。

## 修复方案（候选，未选定）
- 方案 A：去重键纳入 `(sectionHeading, parentIndentPath, exactCaseNormalizedText)`，且逆补丁保存原插入行索引/前驱锚点（代价：小幅改动，保无损契约）。
- 方案 B：仅对顶层（零缩进）且同章节下逐字全等的行去重（代价：极简且零误删）。
