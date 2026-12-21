---
status: 排查中
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-784：`slugifyIngestSource` 只取叶子名（仅 README 特判）：不同来源的同名 report.md 被当作同源覆盖

> 严重级别：P1（不同交付包的两个 `report.md` 在常态下得到同一 `sourceSlug` → `recordedSlug === sourceSlug` 分支把先入库的那份归档并覆盖；BUG-658「不同来源绝不覆盖」只修好了 README）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

Round-1 BUG-658 修复邻格：读 `slugifyIngestSource` 的 README 特判，构造两个不同目录的 `report.md` 走 `ingestFileIntoKnowledgeDir`。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-slug-collision-2.ts
```

## 现象与现场证据

```
a target: .../knowledge/report.md
b target: .../knowledge/report.md
same target: true
b.supersededRelPath: report.md
final report.md content: "# Beta report\n\nBETA_UNIQUE_PAYLOAD_222\n"
alpha payload survived: false
```

- `ingest-target.ts:185-205` 的 `slugifyIngestSource` 只在 `stemLower === 'readme'` 时拼父目录；其他文件名只留 tail。
- `host-fs-gateway.ts:426-455` 的 `recordedSlug === sourceSlug` → `finalRel = baseRel` → `476-488` 把旧文件 rename 进 `.archive/` 再写新内容。
- `probe-slug-collision-4.ts` 另证：无预置 index.yaml 时，一次幂等重入库后 `fileSources: report.md: report` 也会触发。
- 相反证据：`tests/core/knowledge-round1-s2.spec.ts:222-223` 只断言 README 的两个 slug 不同；没有两个不同来源 `report.md` 的用例。

## 根因（读码确认）

- `sourceSlug` 的取值域被压缩成叶子名；README 的「父目录-README」表示没有推广到同名普通文件。

## 复现

1. 建 `knowledge/index.yaml`（id kb，internal/curated）。
2. 建 `deliverables/alpha/report.md` 与 `deliverables/beta/report.md`（内容不同）。
3. 两次 `ingestFileIntoKnowledgeDir({sourceCanonicalPath, targetDir, fileName: 'report.md', sourceCoordinate: <各自路径>, ...})`。
4. 第二次 `targetAbsPath` 与第一次相同、`supersededRelPath === 'report.md'`、alpha 内容只剩 `.archive/`。

## 修复方案（候选，未选定）

- 方案 A：非 README 也拼来源目录（`parentDirName-tail`）或加 `sourceCoordinate` 的 hash 片段（代价：文件名变长）。
- 方案 B：`fileSources` 从 slug 改成 `{slug, sourceKey}`，只有坐标相同才允许同名覆盖（代价：index.yaml 结构迁移）。
- 方案 C：只有 sourceCoordinate 完全相等时才 `finalRel = baseRel`（代价：需存坐标原文、旧数据回填）。
