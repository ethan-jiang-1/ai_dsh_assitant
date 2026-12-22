---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-932：parseAndApplyConsolidation 误删非 bullet 正文/标题（BUG-699 绕过）且 append 漏检冲突冻结

> 严重级别：P1（守卫绕过 / 矛盾未冻结）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S5 4-shot 对抗复核抓出 #1–#10（未索引同级机密目录、目标 skills/knowledge 软链与 boundaries、routines/matters 软链与 EACCES、telemetry 恶意字段形状、散文隔开缩进父子与重复 Undo 定位、标点噪声与 4 字中文证据、DREAM_JOURNAL_LIMIT 死常量、假绿测试加固）已当场修齐；#10（addDreamSuppression 调用顺序）纳入紧邻的 S6 统一前置守卫 ｜ 去向：none

## 抓法
读码审计 `src/core/brain/consolidate.ts:246-260,297-317` 并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `consolidate.ts:297-317` 只对首个匹配行 `targetLine` 检查 bullet 前缀，随后用 `lines.filter(line => !isTargetLine(line))` 删除全部匹配行（包括同内容的非 bullet 正文/标题）。
- 实跑探针输出：`P_CONSOLIDATE_DEL: {"applied":1,"nextMemory":"# M\n"}`（输入 `# M\n- Foo\nFoo\n` 删除 `- Foo` 时连带删除了正文行 `Foo`）。
- 源码 `:246-260`：`op: 'append'` 未调用 `findConflictingLine`，会静默追加与既有同主题冲突的条目。

## 根因（读码确认）
- 校验范围（`find` 首行）与变异范围（`filter` 全行）不一致，且 `append` 分支遗漏了与 `rewrite` 对称的冲突冻结检查。

## 复现
1. 调用 `parseAndApplyConsolidation({ rawOutput: JSON.stringify({ operations: [{ op: "delete", targetText: "Foo" }] }), currentMemory: "# M\n- Foo\nFoo\n", untrusted: false, sourceSessionId: "s1", nowIso: "2026-12-23T00:00:00Z" })`。
2. 确认 `nextMemory` 为 `"# M\n"`，正文行 `Foo` 一并丢失。

## 修复方案（候选，未选定）
- 方案 A：仅删除命中的单个 bullet 行（同时校验 `isBullet(line)` 且只删匹配行号），并在 `append` 分支接入 `findConflictingLine` 冲突冻结（代价：极小）。
- 方案 B：仅给 `.filter` 回调补 `!/^\s*[-*•]\s+/` 排除非 bullet（代价：仍可能一次删多条重复 bullet 且漏 `append` 冲突检查）。

## 修好定义
- 值域：`tests/core/dream-core.spec.ts` — 验证 `# M\n- Foo\nFoo\n` 仅删 `- Foo` 保留正文 `Foo`，且冲突 append 冻结至 `newConflicts`。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：单步纯变换。
- 相反证据：既有 `BUG-167/194/699` 记忆巩固测试全绿。
