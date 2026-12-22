---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-931：computeDeterministicLosslessClean 静默删除不同父节点/章节或大小写不同的 bullet 且 Undo 错放文末

> 严重级别：P1（静默丢记忆 / 往返不可逆）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S5 4-shot 对抗复核抓出 #1–#10（未索引同级机密目录、目标 skills/knowledge 软链与 boundaries、routines/matters 软链与 EACCES、telemetry 恶意字段形状、散文隔开缩进父子与重复 Undo 定位、标点噪声与 4 字中文证据、DREAM_JOURNAL_LIMIT 死常量、假绿测试加固）已当场修齐；#10（addDreamSuppression 调用顺序）纳入紧邻的 S6 统一前置守卫 ｜ 去向：none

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

## 修好定义
- 值域：`tests/core/dream-core.spec.ts` — 覆盖父子间带散文备注的 `Project A/B` 保留与重复行 Undo 回到 `## Sec 2` 之前。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：纯文本结构转换。
- 相反证据：既有顶层重复与空占位清理测试全绿。
