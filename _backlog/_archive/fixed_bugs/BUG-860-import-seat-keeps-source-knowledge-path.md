---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-860：importSeatPackage 保留源席 `scope:seat` 知识 path（`advisors/<旧id>/knowledge`）：文件拷到新席目录，声明在解析时被静默丢弃

> 严重级别：P2（席位导入成功后其专属知识集合静默消失，resolveSeatKnowledgeCollections 不再返回）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s3-knowledge-residual.spec.ts + tests/host/round5-s3-pending-supersede.spec.ts 17/17 绿（修前 11 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 导出→导入往返探针：seat 声明 `knowledge: [{id:'research-memos', scope:'seat', path:'advisors/research/knowledge', ...}]`，export 再 import 成 `market-analyst`，比 source/imported 的 `resolveSeatKnowledgeCollections`。

```
node --import tsx/esm runtime/tmp/scratch/round5/roster/probe-seat-import-knowledge-path-research.ts
```

## 现象与现场证据

```
source resolved collection ids= ["cabinet-handbook","research-knowledge","research-memos"]
export= ok
import= ok
imported knowledge path= [{"id":"research-memos",...,"scope":"seat","path":"advisors/research/knowledge",...}]
destination file at new seat knowledge dir exists= true
old seat knowledge dir exists in destination= false
resolved collection ids= ["cabinet-handbook","market-analyst-knowledge"]
declared finance-memos visible after import? false
```

- 源码：`packages/dsh-smart-assistant/src/core/roster/portability.ts:300-304` 构造 `importedSeat` 时只改 `canDispatch`/`canConsult`，不改 `knowledge[].path`；`:346` 把知识文件拷到 `advisors/<targetId>/knowledge`；`core/knowledge/catalog.ts:568-571` 对不在 `advisors/<newId>/knowledge` 内的 `scope:'seat'` 路径静默丢弃。
- 合同：`docs/contracts/security.md:13`「`scope: shared|seat` 的显式知识路径只能在各自知识根内」；`docs/contracts/data-model.md:22`「`advisors/<seatId>/{seat.yaml, …}` … 专属只读知识集合 `knowledge/`」。

## 根因（读码确认）

import 没有重写 `scope:'seat'` 的 knowledge path 到新席 id；导出的 seat.yaml 仍带旧席路径，而文件已经落在新席目录，解析时被路径围栏丢掉且不报错。

## 复现

1. 席 `research` 声明 `knowledge:[{id:'research-memos', scope:'seat', path:'advisors/research/knowledge', ...}]`；`exportSeatPackage({seatId:'research', ...})`。
2. `importSeatPackage({dataDir: dst, packageDir: pkg, newSeatId:'market-analyst'})` → ok；文件拷到 `advisors/market-analyst/knowledge/…`。
3. `resolveSeatKnowledgeCollections({dataDir: dst, seat: importedSeat})` 不再返回 `research-memos`（source 侧返回）。

## 修复方案（候选，未选定）

- 方案 A：import 时把每条以 `advisors/<oldId>/` 开头的 `scope:'seat'` path 重写为 `advisors/<targetId>/…`（含子目录）再校验/保存。代价：要处理子目录与不安全路径。
- 方案 B：import 时把所有 `scope:'seat'` path 归一到包内拷贝的 `advisors/<targetId>/knowledge` 根。代价：丢失子目录粒度。
- 方案 C：import 时校验每条 path 必须在 `advisors/<targetId>/knowledge` 内，否则 fail-closed。代价：往返仍然坏，只把丢失变响。

## 修好定义

- 值域：导出→以新席 id 导入后，`scope:seat` 知识集合的 path 被改写到 `advisors/<newId>/knowledge`，`resolveSeatKnowledgeCollections` 能返回该集合。`it('BUG-860 值域: 导入后 seat-scope 知识集合仍可解析')`
- 表示：旧席前缀下的子目录后缀保留（`advisors/old/knowledge/sub` → `advisors/new/knowledge/sub`）；`scope:shared` 与 `mount` 路径不动。`it('BUG-860 表示: 只重写旧席前缀、shared scope 路径不动')`
- 时序：导入后 `kb_search` 能命中该席知识文件。`it('BUG-860 时序: 导入后知识集合可被 kb_search 检索')`
- 相反证据：`docs/contracts/security.md:13`（seat 显式知识路径只在各自知识根内）合同赢；既有 import 安全用例不改。
