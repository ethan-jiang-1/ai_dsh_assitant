---
status: 已修
severity: P0
opened: 2026-12-23
source: contract
---

# BUG-957：`index.yaml` `collections[]` 丢弃非法兄弟项后丢失 `excludedRoots`，机密子目录以 `public` 泄漏给外联席

> 严重级别：P0（跨密级机密隔离击穿：父集合 `path: .` 将被丢弃的机密子目录文件暴露给 `cabinet-external`）｜发现：2026-12-23（Round-7 对抗审计 · Squad 2 · Knowledge）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（dc9c0c95）补齐 `collections[]` 顶层未知枚举用例并全绿；兄弟点 `host-fs-gateway.ts` `readIndexDocument` 软链对账随 S2 一并收口｜去向：none

## 抓法
RE-51 `catalog.ts` vs `ingest-target.ts` 差分审计 + `pnpm exec tsx -e` 实跑畸形 `collections[]` 与软链 `index.yaml` 探针。

## 现象与现场证据
- 探针输出：
  - `external seat collections: [ { id: 'root-pub', cls: 'public', excludedRoots: undefined } ]`
  - `external seat search hits: [ { col: 'root-pub', cls: 'public', path: 'secret/board.md' } ]`
  - `Case B catalog cls/trust: [ { id: 'sub-a', cls: 'internal', trust: 'curated' } ]` vs `Case B ingest-target: REFUSED:...`
  - `Case C (top-level conf/untrusted ignored): [ { id: 'sub-a', cls: 'internal', trust: 'curated' } ]`
  - `symlinked index.yaml accepted?: [ { id: 'hijacked', cls: 'public' } ]`

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/knowledge/catalog.ts:127-147`（`parseKnowledgeIndexCollections`）静默跳过 `id` 不合法（如大写 `Secret_Board`）、缺 `title` 或 `path` 畸形的条目；`discoverKnowledgeDirectory`（406-464 行）仅在 `out.length === 0` 时调用 `lockedDown()`，导致存活的父级 `path: .`（`public`）丢失该子目录的 `excludedRoots`。此外 `catalog.ts` 未在 `collections[]` 模式下检查顶层未知枚举（与 `ingest-target.ts:81` 失步）、忽略顶层 `classification: confidential` / `trust: external-untrusted` 下限，且 `catalog.ts:384` 与 `ingest-target.ts:62` 均未拒收软链 `index.yaml`。

## 复现
1. 创建 `shared/knowledge/secret/board.md`，在 `shared/knowledge/index.yaml` 配置 `root-pub`（`path: .`, `classification: public`）与非法 ID 兄弟项 `Secret_Board`（`path: secret`, `classification: confidential`）。
2. 为 `cabinet-external` / `internal` 席调用 `resolveSeatKnowledgeCollections`。
3. 执行 `CabinetKnowledgeIndex.search` 检索 `secret/board.md` 正文，命中结果以 `classification: 'public'` 返回。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`parseKnowledgeIndexCollections` 返回 `{ entries, invalidCount }`，当 `invalidCount > 0` 时 fail-closed 锁定整个目录并拒绝入库；两边统一检查顶层枚举、将顶层 `classification`/`trust` 作为子条目单调下限，并用 `lstatSync` 拒绝软链 `index.yaml`。（代价：单个兄弟项拼写错误会锁定该知识目录直至修复，与 BUG-688/786/852 策略一致。）
- 方案 B：仍保留合法兄弟项，仅把非法项的 `path` 注入父集合 `excludedRoots`。（代价：无法处理 `path` 本身畸形的条目。）

## 修好定义
- 值域：`collections[]` 含任一非法兄弟项（非法 ID/空标题/越界路径/非对象）时 `invalidCount > 0` 触发 `lockedDown()` 与入库拒收；顶层未知枚举同样 fail-closed（`tests/core/knowledge-and-policy-invariants.spec.ts` BUG-957 用例）。
- 表示：顶层 `classification`/`trust` 作为子条目单调下限只升不降；软链或非常规文件 `index.yaml` 在 `catalog.ts` 与 `ingest-target.ts` 均被 `lstatSync` 拒绝。
- 时序：损坏/软链状态下 `resolveSeatKnowledgeCollections` 返回 `[]`（external 席），`resolveKnowledgeIngestTarget` 返回 `{ ok: false }`，不写盘、不降级。
- 相反证据：`parseKnowledgeIndexCollections` 全仓仅 `catalog.ts` 与 `ingest-target.ts` 消费，完全遵循 BUG-688/786/852/920 fail-closed 契约。
