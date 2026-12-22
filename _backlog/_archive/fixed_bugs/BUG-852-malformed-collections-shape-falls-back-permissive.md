---
status: 已修
severity: P1
opened: 2026-12-22
source: audit
---

# BUG-852：index.yaml 的 `collections` 是 mapping/字符串时静默回落单集合 internal/curated 默认：external 席读到机密内容

> 严重级别：P1（`collections` 存在但形状不合法 → 回落单集合默认 → external 席 kb_search 命中本应机密/不可见的文档）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s1-knowledge-isolation.spec.ts 15/15 绿（修前 12 红→修后 15），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 值域/形状探针：把 `collections` 写成对象或字符串（「存在但不可解析」），对照合法数组形状，观察 `resolveSeatKnowledgeCollections` 与索引检索对 `cabinet-external` 席的结果。

```
node --import tsx/esm runtime/tmp/scratch/round5/knowledge/probe-index-malformed-collections.ts
```

## 现象与现场证据

```
{"label":"collections-array (valid)","externalSeatCollections":[],"hitCount":0}
{"label":"collections-object (malformed shape)","externalSeatCollections":[{"id":"shared-knowledge","classification":"internal","trust":"curated","path":"shared/knowledge"}],"hitCount":1,"hits":[{"collectionId":"shared-knowledge","classification":"internal","trust":"curated"}]}
{"label":"collections-string (malformed shape)","externalSeatCollections":[{"id":"shared-knowledge","classification":"internal","trust":"curated","path":"shared/knowledge"}],"hitCount":1}
```

- 源码：`packages/dsh-smart-assistant/src/core/knowledge/catalog.ts:404` 只判断 `Array.isArray(raw.collections)`；不是数组就掉到单集合分支（`:455-472`），用 `defaults.defaultClassification` / `defaults.defaultTrust`（shared → internal/curated）。
- 合同：`docs/contracts/security.md:13`「存在但不可解析的 `index.yaml` 按 `confidential` + `external-untrusted` fail-closed」；BUG-786 已确立「present-but-invalid 声明应锁死整份 index，而不是回落 internal/curated」。

## 根因（读码确认）

`discoverKnowledgeDirectory` 没有检查「`collections` 键存在但不是数组」这种 present-but-invalid 声明；`hasUnknownKnowledgeEnum`（`:455`）只检查顶层枚举字段，于是对象/字符串形状被当成「没有 collections 的单集合 index」。

## 复现

1. 写 `<dataDir>/shared/knowledge/index.yaml`：`collections:\n  id: sec\n  title: Sec\n  path: secret\n  classification: confidential\n  trust: curated\n`（值是 mapping），并在 `secret/memo.md` 放机密内容。
2. `resolveSeatKnowledgeCollections({ dataDir, seat: externalSeat })` → 返回 `shared-knowledge` `internal`/`curated`（未过滤，docCount 1）。
3. `new CabinetKnowledgeIndex(':memory:').search(...)` → external 席拿到 1 条 `classification: internal` 的 hit；合法数组对照为 0。

## 修复方案（候选，未选定）

- 方案 A：`discoverKnowledgeDirectory` 里 `Object.hasOwn(raw,'collections') && !Array.isArray(raw.collections)` → `lockedDown()`（与 BUG-786 一致）。代价：以前「忽略垃圾」的 index 变成锁死集合。
- 方案 B：在 core 内按 `knowledge-index.schema.json` 的 oneOf 形状校验整份 index，不合形状即 lockedDown。代价：core 要有一份 schema 校验器。
- 方案 C：只要出现 `collections` 形式标记就不再走单集合分支。代价：对非法数组（已锁死）路径也要统一行为。

## 修好定义

- 值域：`collections` 为对象 / 字符串 / 数字 / null 时 `discoverKnowledgeDirectory` 返回锁定集合（`confidential` + `external-untrusted`），`cabinet-external` 席 0 命中；`collections` 缺失仍走单集合分支；合法数组与空数组行为不变。`it('BUG-852 值域: collections 非数组形状锁死整份 index')`
- 表示：`collections: {…}` 与 `collections: "x"` 同判 fail-closed，不按字段值分叉。`it('BUG-852 表示: 对象与字符串形状同判锁死')`
- 时序：锁死后 `resolveSeatKnowledgeCollections` 不再把 `shared-knowledge` 以 internal/curated 返回，external 席检索 0 命中；修复前后发现都无缓存可失效。`it('BUG-852 时序: external 席不再命中锁死 index')`
- 相反证据：`docs/contracts/security.md:13` 合同赢（存在但不可解析 → confidential + external-untrusted）；既有合法数组用例（round4-r3-knowledge-core.spec.ts）不改。
