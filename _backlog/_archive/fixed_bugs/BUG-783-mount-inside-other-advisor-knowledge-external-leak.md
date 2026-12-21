---
status: 已修
severity: P0
opened: 2026-12-21
source: contract
---

# BUG-783：`scope: mount` 可指向 `<dataDir>/advisors/<别席>/knowledge`：external 席以 public 标签检索别席机密知识

> 严重级别：P0（`validateKnowledgeCollection` 返回 ok、`resolveSeatKnowledgeCollections` 保留该集合，external 席 `kb_search` 直接命中另一机密席位的知识文档且标 `classification: public`，不触发 confidentialRead 污点）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r1-knowledge-*.spec.ts + round4-r1b 12/12 绿（修前红） ｜ 去向：none

## 抓法

合同定向探索：安全合同写明 external 席「硬拒读 … 其他幕僚目录」且 mount 与 authorizedDirs 同规则。用真实 userHome/dshHome/dataDir 布局，给 external 席一条 `scope: mount, path: <dataDir>/advisors/finance/knowledge, classification: public` 的声明，直调 validate / resolve / search。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-mount-inside-datadir.ts
```

## 现象与现场证据

```
validateKnowledgeCollection: {"kind":"ok","value":{"id":"peek","title":"Peek","scope":"mount","path":".../cabinet/advisors/finance/knowledge","classification":"public","trust":"curated","readOnly":true}}
isForbiddenAuthorizedDir(financeKb): undefined
collections: [{"id":"peek","cls":"public","root":".../cabinet/advisors/finance/knowledge"}]
hits: [{"id":"peek","path":"margin.md","cls":"public","trust":"curated"}]
```

- `catalog.ts:125-137` 的 mount 分支只调 `assertAllowedExternalRoot`；`catalog.ts:460-466` 运行期同。
- `ifc/paths.ts:243-296` 的 `isForbiddenAuthorizedDir` 只判 `covers(dataDir)` / inside `shared/confidential` / `covers(advisors)`——`<dataDir>/advisors/finance/knowledge` 既不覆盖 `advisors` 根也不在 `shared/confidential` 下 → 返回 undefined。
- `toExplicitCollection` 只对 `scope: shared|seat` 限制「必须在自己的知识根内」，mount 完全跳过；discoveredCollections 不含别席的集合，merge 也拿不到它的 confidential 级。
- 相反证据：`tests/core/knowledge-mount-fences.spec.ts` 测了 `~`/`userHome`/`.ssh`/`dshHome`/`shared/confidential`/`/etc`/`/` 与符号链接，但没有 `<dataDir>/advisors/<other>/knowledge` 用例。

## 根因（读码确认）

- 同一个禁区（`advisors/`）只拦了「覆盖根」（covers），没拦「位于根内」（inside）的 mount；mount 与 shared/seat 的「只允许自己的根」不对称。

## 复现

1. 建 `dataDir/advisors/finance/knowledge/index.yaml`（classification: confidential）+ `margin.md`。
2. 给 cabinet-external 席 `knowledge: [{id: peek, title: Peek, scope: mount, path: '<dataDir>/advisors/finance/knowledge', classification: public, trust: curated}]`。
3. `validateKnowledgeCollection(...)` → `kind: ok`；`resolveSeatKnowledgeCollections` 含 `peek`；`CabinetKnowledgeIndex.search` 命中 `margin.md` 且 `classification: public`。

## 修复方案（候选，未选定）

- 方案 A：`isForbiddenAuthorizedDir` 增加「insideOrEqual(dataDir/advisors) 就拒」（代价：可能过严，需确认合法用法）。
- 方案 B：在 `validateKnowledgeCollection` / `toExplicitCollection` 的 mount 分支额外拒 `isInsideDir(canonical, dataDir/advisors)` 与 shared/confidential、shared/dream（代价：多一个检查点，需共用 helper 防漂移）。
- 方案 C：`resolveSeatKnowledgeCollections` 末尾统一校验任何 collection root 不得与别席 `advisors/<id>/**` 相交（代价：需全部席位上下文）。

## 修好定义

- 值域：`boundaries.dataDir` 给出时，`advisors` 根（covers）、`advisors/<id>`、`advisors/<id>/knowledge` 与不存在的 `advisors/<ghost>/knowledge` 一律拒；`boundaries.dataDir` 缺省时校验期无法知道数据根，但 `resolveSeatKnowledgeCollections` 以必填 `dataDir` 仍在运行期丢弃（fail-closed）；`advisors-backup/...` 这类同前缀兄弟目录不误伤。见 `it('BUG-783: validateKnowledgeCollection refuses a mount root inside <dataDir>/advisors/<other>/knowledge')`、`it('BUG-783: resolveSeatKnowledgeCollections drops a legacy advisors-tree mount and kb_search cannot reach the other seat document')`、`it('BUG-783: the advisors-tree fence does not over-block unrelated mounts, sibling prefix names or shared knowledge mounts')`。
- 表示：直写 / 尾斜杠 / `..` 归一 / 符号链接祖先 / 不存在路径五种拼写，`validateKnowledgeCollection` 与 `resolveSeatKnowledgeCollections` 同判；`cabinet-external` / `cabinet-general` / `cabinet-sealed` 三档同拒（禁区与档位无关）。见 `it('BUG-783 matrix: lexical, trailing-slash, ..-normalized, symlinked and non-existent advisors spellings are refused at validation and resolution')`。
- 时序：判定不依赖目录是否已经存在（先声明后落盘也拒），解析每次现算、无缓存。见 `it('BUG-783 matrix: ...')`。
- 相反证据：`tests/core/knowledge-mount-fences.spec.ts` 的合法外部 mount（`still accepts a legitimate mount and makes it searchable`）、BUG-652 的全部拒绝面与 BUG-678 的 shared/seat scope 边界继续绿；`tests/core/knowledge-and-ifc.spec.ts` BUG-639 旧夹具曾用 `scope: mount` 指向本席 `advisors/<id>/custom-kb`，按安全合同「`scope: mount` 与 authorizedDirs 同规则、advisors 是私有禁区」改写为 `<root>/custom/...` 外部挂载目录（保留 BUG-639 的跨席同 id/同根哈希隔离断言）。
- 矩阵行：`scope: mount` 校验/解析 × 档位（cabinet-external / cabinet-general / cabinet-sealed）× 入口（validateKnowledgeCollection / validateSeatKnowledge / resolveSeatKnowledgeCollections / kb_search）× 路径拼写（直写 / 尾斜杠 / `..` / 符号链接祖先 / 不存在）× 目录（advisors/<other>/knowledge、advisors/<self>/knowledge、advisors 根、无关外部目录）→ 同一禁区同判；由 `it('BUG-783 matrix: ...')` 与 `it('BUG-783: resolveSeatKnowledgeCollections drops ...')` 覆盖。

## 修复落地（2026-12-21）

**变更**
- `packages/dsh-smart-assistant/src/core/knowledge/catalog.ts`：新增 `advisorsTreeMountRefusal(candidate, dataDir)`；`validateKnowledgeCollection` 的 mount 分支（校验期）与 `toExplicitCollection` 的 mount 分支（解析期）各调用一次，拒绝等于或位于 `<dataDir>/advisors` 内的根（词法 + canonical 双判，覆盖尾斜杠 / `..` / 符号链接祖先 / 大小写折叠）。`boundaries.dataDir` 缺省时校验期无从得知数据根，但 `resolveSeatKnowledgeCollections` 必填 `dataDir` 仍在运行期丢弃。未改 `core/ifc/paths.ts`。
- `tests/core/knowledge-and-ifc.spec.ts`：BUG-639 旧夹具把 `scope: mount` 指向本席 `advisors/<id>/custom-kb`，按合同改为 `<root>/custom-kb/<id>` 外部目录（保留 BUG-639 的跨席同 id / 同根哈希隔离断言）。

**回归**
- 新文件 `tests/core/round4-r1-knowledge-mount-advisors.spec.ts`（4 its）：
  - `BUG-783: validateKnowledgeCollection refuses a mount root inside <dataDir>/advisors/<other>/knowledge`
  - `BUG-783 matrix: lexical, trailing-slash, ..-normalized, symlinked and non-existent advisors spellings are refused at validation and resolution`
  - `BUG-783: resolveSeatKnowledgeCollections drops a legacy advisors-tree mount and kb_search cannot reach the other seat document`
  - `BUG-783: the advisors-tree fence does not over-block unrelated mounts, sibling prefix names or shared knowledge mounts`
- 修前红（同一命令）：`Tests 7 failed | 1 passed (8)`，3 条 BUG-783 红：`validateKnowledgeCollection ... expected 'ok' to be 'corrupt'`、`expected true to be false`（`cols` 含 `peek`）。修后：`Tests 8 passed (8)`。
- 探针复跑（`pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-mount-inside-datadir.ts`）：`validateKnowledgeCollection: {"kind":"corrupt",...}`、`collections: []`、`hits: []`。
- 相邻 suite 全绿：core 10 files / 45 tests 与 host 4 files / 30 tests（清单同 BUG-782 卡）；`knowledge-and-ifc.spec.ts` 改写后 5 tests 全绿。
