---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-792：`path: ./market` 这类合法相对拼写被 `isSafeRelativeSubpath` 拒绝：集合静默消失并整目录锁成 confidential

> 严重级别：P2（`./market` / `./` 是合法的相对拼写却被当越界，集合静默消失；discovery 返回 lockedDown 的 `shared-knowledge` confidential 级）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

值域/表示轴：用 `./market` 与 `market` 对照 discovery 与 ingest target。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-dot-slash-path.ts
```

## 现象与现场证据

```
isSafeRelativeSubpath('./market'): false
discovery: [{"id":"shared-knowledge","cls":"confidential"}]
ingest target: 退回 single layout
```

- `catalog.ts:85-91` 的 `isSafeRelativeSubpath` 把 `.` 段与 `..` 一起拒绝。
- 集合因 `if (subPath !== '.' && !isSafeRelativeSubpath(subPath)) continue` 被跳过；`out.length === 0` → `lockedDown()`（confidential）。
- 相反证据：无测试覆盖 `./` 前缀的合法路径。

## 根因（读码确认）

- 相对路径规范化（`.` 段）与越界判定混在一起：没有先 normalize 再判。

## 复现

1. 写 `collections: [{id: market, title: Market, path: ./market, classification: internal}]`。
2. `discoverKnowledgeDirectory` → 只剩 lockedDown 的 `shared-knowledge`（confidential）。
3. 把 path 改成 `market` → 恢复正常。

## 修复方案（候选，未选定）

- 方案 A：先 normalize 相对路径（去掉 `.` 段）再判越界（代价：小）。
- 方案 B：`isSafeRelativeSubpath` 接受 `.` 段但拒绝 `..`（代价：小，需单测）。
- 方案 C：在 discovery 报错指出非法 path，而非静默跳过（代价：语义变化）。
