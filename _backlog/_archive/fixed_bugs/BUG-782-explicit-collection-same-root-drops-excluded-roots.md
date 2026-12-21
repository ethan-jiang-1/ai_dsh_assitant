---
status: 已修
severity: P0
opened: 2026-12-21
source: contract
---

# BUG-782：显式知识集合与 discovered 根同根时丢失 excludedRoots：cabinet-external 可 kb_search 嵌套机密集合

> 严重级别：P0（external 席可经 `kb_search` 检索 `shared/knowledge/secret/` 的 confidential 文档，命中被标成 `public`、不置 `confidentialRead` 污点——BUG-677 的同类泄露借「显式声明」回潮）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r1-knowledge-*.spec.ts + round4-r1b 12/12 绿（修前红） ｜ 去向：none

## 抓法

合同定向探索：`shared/knowledge/index.yaml` 用 `collections:` 声明父集合 `pub`（path `.`，public）+ 子集合 `sec`（path `secret`，confidential）；再给 external 席加一条同根的显式 `seat.knowledge` 声明（`scope: shared, path: shared/knowledge, classification: public`），直调 `resolveSeatKnowledgeCollections` + `CabinetKnowledgeIndex.search`。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-excluded-roots.ts
```

## 现象与现场证据

```
baseline ids: [ 'pub' ]
baseline excludedRoots: [".../shared/knowledge/secret"]
with explicit ids: [ 'pub', 'my-shared' ]
leak collection excludedRoots: undefined
search hits for confidential token: 1
hits: [{"id":"my-shared","path":"secret/payroll.md","cls":"public"}]
matchKnowledgeCollectionPath(canonical secret): {"matched":true,"id":"my-shared","classification":"public","trust":"curated"}
```

- `catalog.ts:359-364` 给 discovered 父集合算了 `excludedRoots`；`catalog.ts:489-502` 的 `toExplicitCollection` 返回对象没有 `excludedRoots`，`479-488` 只合并 classification / trust / untrustedFiles。
- `resolveSeatKnowledgeCollections` 的 `byId` 按 id 去重（不是 root）；`pub` 与显式 `my-shared` 同根不同 id，二者都进结果。
- `index-engine.ts:614` 用 `col.excludedRoots` 做子集合排除；`my-shared` 没有该字段 → 把 `secret/payroll.md` 索引在 `my-shared` 名下，`hit.classification = col.classification = public`。
- 相反证据：`tests/core/knowledge-round1-s2.spec.ts:105-106` 的 BUG-677 只测 discovered 分支的 excludedRoots 与 external 的 `matched === false`；BUG-678 的回归只测显式声明保持 untrustedFiles/分类升级，没测 excludedRoots 保留。

## 根因（读码确认）

- `toExplicitCollection` 只从 `discoveredMatch` 合并分类/可信度/untrustedFiles，漏了同根 discovered 父集合的 `excludedRoots`（同一语义两条路径，一条有排除面一条没有）。

## 复现

1. 建 `dataDir/shared/knowledge/{index.yaml, poll-notes.md, secret/payroll.md}`，index 写 `collections: [{id: pub, title: Pub, path: ., classification: public}, {id: sec, title: Sec, path: secret, classification: confidential}]`。
2. 给 cabinet-external 席的 `seat.knowledge` 加 `{id: my-shared, title: My Shared, scope: shared, path: shared/knowledge, classification: public, trust: curated}`。
3. `resolveSeatKnowledgeCollections({dataDir, seat})` → 含 `my-shared` 且 `excludedRoots === undefined`；`search('TOP_SECRET_PAYROLL_PROBE_998877', {collections})` → 1 条 `my-shared / secret/payroll.md / public`。

## 修复方案（候选，未选定）

- 方案 A：`toExplicitCollection` 继承 `discoveredMatch?.excludedRoots`，并把 excludedRoots 纳入合并白名单（代价：小，需补回归）。
- 方案 B：在 `resolveSeatKnowledgeCollections` 收尾对所有同 root 集合统一重算 excludedRoots（单一入口，代价：中，需复核最长前缀匹配）。
- 方案 C：禁止显式声明与 discovered 同 root（直接沿用 discovered 的更严密级）（代价：会悄悄丢主人的声明）。

## 修好定义

- 值域：`seat.knowledge` 显式声明 `classification: public | internal | confidential`、`trust: curated | external-untrusted` 与同根 discovered 元数据组合时排除面都保留；外部档 `confidential` 显式声明仍按既有规则被 `isPermittedForSeat` 过滤；无嵌套集合时 `excludedRoots` 保持 `undefined`（无排除面），`seat.knowledge` 缺省时仍走 discovered 的 BUG-677 行为。`excludedRoots` 不是可声明字段（`validateKnowledgeCollection` 仍以未知键拒绝，不得由 spec 伪造）。见 `it('BUG-782 value-domain: inherited exclusion holds for every explicit classification and trust declared for the same root')` 与 `it('BUG-782 timing: excludedRoots are recomputed when a nested collection is added or removed after the explicit declaration')`。
- 表示：同一根的无尾斜杠 / 尾斜杠 / `scope: seat` 同根 / `scope: mount` 绝对路径别名 / 同根多个不同 id，全部继承同一 `excludedRoots` 判定。见 `it('BUG-782 matrix: trailing slash, duplicate id, seat scope and mount alias spellings inherit the same excludedRoots verdict')`。
- 时序：显式声明在先、`index.yaml` 新增或移除嵌套集合在后时，下一次 `resolveSeatKnowledgeCollections` 重算排除面（无跨调用缓存）。见 `it('BUG-782 timing: excludedRoots are recomputed when a nested collection is added or removed after the explicit declaration')`。
- 相反证据：`tests/core/knowledge-round1-s2.spec.ts` 的 BUG-677（discovered 父集合排除嵌套 confidential、external `matchKnowledgeCollectionPath(...).matched === false`、general 仍命中 `sec`）与 BUG-678（显式声明保留同根 `untrustedFiles`、分类只升不降）必须继续绿；`tests/core/knowledge-mount-fences.spec.ts` 的合法 mount 仍可检索。
- 矩阵行：知识集合解析 × 档位（cabinet-external / cabinet-general）× 显式 scope（shared / seat / mount）× 路径拼写（无斜杠 / 尾斜杠 / 绝对 mount 别名）× 根关系（同根 / 嵌套子根）→ 同根显式集合必须继承 `excludedRoots`，嵌套 confidential 对 external 不命中；由 `it('BUG-782: explicit same-root shared declaration inherits excludedRoots and cannot search the nested confidential collection')`、`it('BUG-782 matrix: ...')` 覆盖。

## 修复落地（2026-12-21）

**变更**
- `packages/dsh-smart-assistant/src/core/knowledge/catalog.ts`：`resolveSeatKnowledgeCollections` 保留全部已解析集合（含被 `isPermittedForSeat` 过滤的）并在唯一出口按全部集合根统一重算 `excludedRoots` —— 每个集合根是其所有祖先集合的排除面；同根显式声明因此继承 discovered 父集合的排除面，clearance 过滤掉的嵌套 confidential 集合仍作为父集合的排除面。未改 `core/ifc/paths.ts`。

**回归**
- 新文件 `tests/core/round4-r1-knowledge-excluded-roots.spec.ts`（4 its）：
  - `BUG-782: explicit same-root shared declaration inherits excludedRoots and cannot search the nested confidential collection`
  - `BUG-782 value-domain: inherited exclusion holds for every explicit classification and trust declared for the same root`
  - `BUG-782 matrix: trailing slash, duplicate id, seat scope and mount alias spellings inherit the same excludedRoots verdict`
  - `BUG-782 timing: excludedRoots are recomputed when a nested collection is added or removed after the explicit declaration`
- 修前红（`pnpm exec tsx checks/test/run.ts tests/core/round4-r1-knowledge-excluded-roots.spec.ts tests/core/round4-r1-knowledge-mount-advisors.spec.ts`）：`Tests 7 failed | 1 passed (8)`，4 条 BUG-782 全红：`expected undefined to contain .../shared/knowledge/secret`、`expected true to be false`（`matchKnowledgeCollectionPath` 命中）、`search hits for confidential token: 1`。修后同一命令：`Tests 8 passed (8)`。
- 探针复跑（`pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-excluded-roots.ts`）：`leak collection excludedRoots: [".../shared/knowledge/secret"]`、`search hits for confidential token: 0`、`matchKnowledgeCollectionPath(canonical secret): {"matched":false}`；baseline 的 `pub` 与 public 命中仍正常。
- 相邻 suite 全绿：core 10 files / 45 tests（`knowledge-round1-s2` 6、`knowledge-mount-fences` 10、`knowledge-and-ifc` 5、`round3-r2-corrupt-index-ingest` 1、`dream-guard-matrix`、`validate-runtime-parity`、`customization-invariants`、`portability`、两条新回归）；host 4 files / 30 tests（`knowledge-ingest-seams`、`ingest-trust-and-source-seams`、`ingest-entry-point-parity`、`ifc-taint-hardening`）。
- 改动文件仅：`core/knowledge/catalog.ts`、两条新测试文件、`tests/core/knowledge-and-ifc.spec.ts`（BUG-639 夹具随 783 改路径）、本卡与 BUG-783 卡。
- 残余风险（不属本卡根因，未修，建议另卡复核）：显式 `scope: shared|seat` 路径若指向某 discovered confidential 集合**内部子目录**（非同一 root），`discoveredMatch` 仍只按 root 精确匹配、取不到祖先集合的密级，显式声明可把该子目录标成 `public` 并被 external 席检索（`runtime/tmp/scratch/round4/r1/probe-explicit-subdir-downgrade.ts` 已复现：`hits: [{id:'sub', p:'payroll.md', cls:'public'}]`）。
