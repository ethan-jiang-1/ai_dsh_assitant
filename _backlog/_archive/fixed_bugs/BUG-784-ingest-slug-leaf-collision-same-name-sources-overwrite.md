---
status: 已修
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-784：`slugifyIngestSource` 只取叶子名（仅 README 特判）：不同来源的同名 report.md 被当作同源覆盖

> 严重级别：P1（不同交付包的两个 `report.md` 在常态下得到同一 `sourceSlug` → `recordedSlug === sourceSlug` 分支把先入库的那份归档并覆盖；BUG-658「不同来源绝不覆盖」只修好了 README）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r3-knowledge-core.spec.ts + tests/host/round4-r3-knowledge-ingest.spec.ts 32/32 绿（修前 26 红） ｜ 去向：none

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

## 修好定义

- **值域**：`slugifyIngestSource` 对「坐标有目录、叶子同名」的任意文件都取来源目录语境（末两段目录 + 叶子，附短哈希），不同来源不再共享 slug；无坐标时仍回落到 fallback。`it('BUG-784 value: distinct source coordinates sharing a leaf name produce distinct slugs and never overwrite each other')`。
- **表示**：同一来源的绝对/相对坐标（同末段）得到同一 slug；`/a/shared/report.md` 与 `/b/shared/report.md` 这类父目录同名的不同来源也因上下文哈希区分。`it('BUG-784 representation: absolute and relative spellings of the same source coordinate share one slug')`。
- **时序**：第二来源同名入库后，第一来源下一版仍落到自己的 base 文件并归档旧版（superseded），不产生限定名副本。`it('BUG-784 timing: same-source updates still supersede their own file after a second source shares the leaf')`。
- **相反证据**：`tests/host/knowledge-ingest-seams.spec.ts`「BUG-658 filename collisions never clobber a different source」（两条）与「keeps an ordinary name unchanged when there is nothing to disambiguate」、`tests/core/knowledge-round1-s2.spec.ts`「BUG-689…」继续绿；`tests/host/ingest-entry-point-parity.spec.ts`「S4 knowledge ingest entry points agree」对 HTTP/tool 同落点的断言继续绿。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/core/knowledge/ingest-target.ts`：`slugifyIngestSource` 对任意叶子都带来源目录语境（末两段目录 + 叶子 + 6 位上下文哈希；URL query 参与哈希，绝对/相对拼写同 slug；空坐标仍回落 fallback）。`packages/dsh-smart-assistant/src/host/host-fs-gateway.ts`：无 coordinate/sourceRef 时用 `sourceCanonicalPath` 兜底；首次建 `index.yaml` 时把 `fileSources` 一并写入。
- **回归**：`tests/core/round4-r3-knowledge-core.spec.ts`：`BUG-784 value/representation/timing`（3 条）。修前：2 文件 26 failed / 6 passed（value 同 target 且 alpha 被归档；timing 第二来源覆盖第一来源）→ 修后：41 passed（含既有 `knowledge-ingest-seams` 9 条）。相邻：core 10 files 78/78；host 7 files 32/32；`pnpm typecheck` 5 project 绿。
- **残余风险**：旧 index 的 `fileSources` 存的是旧 slug（无上下文哈希），旧记录上的同源改版会先落限定名副本而非 supersede（不覆盖、不丢数据，未做迁移）；无 coordinate 的调用现在以 `sourceCanonicalPath` 生成 slug，文件名更长。
