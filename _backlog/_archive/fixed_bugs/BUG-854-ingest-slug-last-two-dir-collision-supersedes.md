---
status: 已修
severity: P1
opened: 2026-12-22
source: audit
---

# BUG-854：ingest 来源 slug 只哈希末两级目录 + 叶子：两个深层来源撞 slug，后者把前者当同源更新覆盖归档

> 严重级别：P1（不同来源的同名文件被当「同来源更新版」，第一份被 archive 覆盖；与 BUG-784 的「不同来源绝不覆盖」合同相悖）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s1-knowledge-isolation.spec.ts 15/15 绿（修前 12 红→修后 15），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 差分/碰撞探针：构造两条来源坐标「末两级目录 + 叶子相同、前缀不同」的交付物，调 `slugifyIngestSource` / `ingestFileIntoKnowledgeDir` 看是否同 slug、同目标、谁被 supersede。

```
node --import tsx/esm runtime/tmp/scratch/round5/knowledge/probe-slug-suffix-collision.ts
```

## 现象与现场证据

```
slug A: final-report-370b9d
slug B: final-report-370b9d
slug equal: true
"aTarget": "<root>/shared/knowledge/report.md",
"bTarget": "<root>/shared/knowledge/report.md",
"sameTarget": true,
"bSuperseded": "report.md",
"bArchived": "<root>/shared/knowledge/.archive/…-report.md",
"firstStillHasAlpha": false,
"finalContent": "BETA_PAYLOAD"
```

- 源码：`packages/dsh-smart-assistant/src/core/knowledge/ingest-target.ts:197-202`（`sourceContextDigest` 取 `[...segments.slice(-2), tail]`）与 `:231`（digest 生成）。
- 合同：`docs/contracts/data-model.md:17`「同来源同名的更新版替代旧版、不同来源同名加 `<stem>-<slug>` 限定名，绝不覆盖；被替代的旧文档归档至 `.archive/`」。
- 相反证据：Round-4 的 BUG-784 回归只断言一级共享父目录（`/x/one/shared/report.md` vs `/x/two/shared/report.md`），末两级共享时仍撞。

## 根因（读码确认）

`sourceContextDigest` 有意只取末两级目录，使 `…/2026-12-18-alpha/reports/final/report.md` 与 `…/2026-12-19-beta/reports/final/report.md` 得到同一个 `final-report-370b9d`；`ingestFileIntoKnowledgeDir` 见 `recordedSlug === sourceSlug` 便按「同来源新版本」归档替换。

## 复现

1. 建两个交付源：`…/deliverables/2026-12-18-alpha/reports/final/report.md`（ALPHA）与 `…/deliverables/2026-12-19-beta/reports/final/report.md`（BETA）。
2. 两次 `ingestFileIntoKnowledgeDir`，`fileName:'report.md'`、`sourceCoordinate:<绝对路径>`、同 `indexMeta`。
3. `a.targetAbsPath === b.targetAbsPath`，`b.supersededRelPath === 'report.md'`，ALPHA 内容消失、只剩 BETA。

## 修复方案（候选，未选定）

- 方案 A：digest 改用完整归一化来源坐标（保留可读前缀）。代价：旧 slug 会失效，新入库重新限定（只影响新 ingest）。
- 方案 B：保留现 digest，但写入时检测「同 stem 已有不同 fileSources 所有者」则追加序号/限定。代价：逻辑更复杂、依赖 fileSources 表。
- 方案 C：把来源稳定身份（deliverable dir id / inbox arrival id）纳入 slug。代价：所有调用方要新传参数。

## 修好定义

- 值域：末两级目录 + 叶子相同、前缀不同的两个来源坐标 → slug 不同；完全相同坐标 → 仍同 slug（幂等）；query 差异仍参与 digest。`it('BUG-854 值域: 完整坐标参与 digest')`
- 表示：同一坐标的绝对/相对拼写仍同 slug；不同前缀的来源不再共享 slug。`it('BUG-854 表示: 末两级相同的前缀差异不再撞 slug')`
- 时序：先后 ingest 两个异源同名文件 → 第二个不 supersede 第一个，两份内容都在、`fileSources` 各自登记。`it('BUG-854 时序: 异源同名不互覆')`
- 相反证据：BUG-784 的一级父目录回归仍绿；`docs/contracts/data-model.md:17`（不同来源同名加限定名，绝不覆盖）合同赢。
