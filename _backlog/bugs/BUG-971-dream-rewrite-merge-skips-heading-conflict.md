---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-971：`validateDreamModelOutput` 对 `rewrite` 与 `merge` 跳过 `findConflictingLine`，允许 DREAM 静默覆盖或制造重复冲突规则

> 严重级别：P1（破坏冲突冻结不变量（与 `append` / BUG-699 / BUG-932 失步））｜发现：2026-12-23（Round-7 对抗审计 · Squad 2 · Dream）｜状态：排查中

## 抓法
RE-51 对照审计 `append` vs `rewrite`/`merge` + `pnpm exec tsx -e` 探针。

## 现象与现场证据
- 既有 `sharedMd = "- **Budget**: $100k\n- **Timeline**: Q3\n"`。
- 传入无 `contradicts` 的 `rewrite`（把 `Timeline` 改写成 `**Budget**: $999k`）和 `merge`（合并写入 `**Budget**: $999k`）后：`memoryOps: 2 conflicts: 0 dropped: 0`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/dream/plan.ts:268-281` 将冲突检测限定为 `operation === 'append' ? findConflictingLine(existingText, normalizedBullet) : undefined`。

## 复现
1. 准备含 `**Budget**: $100k` 与 `**Timeline**: Q3` 的 `sharedMd`。
2. 向 `validateDreamModelOutput` 传入无 `contradicts` 字段的 `rewrite` 或 `merge` 产出 `**Budget**: $999k`。
3. 观察 `conflicts.length === 0` 且两项操作均进入 `memoryOps`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：对 `rewrite` 与 `merge` 同样执行 `findConflictingLine`（同名标题值变化且无显式确认一律冻结进 `conflicts[]`）。（代价：DREAM 改写同标题措辞时 `decision` 冲突数量略增，符合 BUG-699 保守原则。）
- 方案 B：仅在 `rewrite`/`merge` 改变了 `BULLET_HEADING_RE` 对应值时冻结。（代价：纯错别字/无标题合并仍可免打扰。）
