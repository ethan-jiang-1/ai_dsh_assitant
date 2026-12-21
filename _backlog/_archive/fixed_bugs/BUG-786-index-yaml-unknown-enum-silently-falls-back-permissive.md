---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-786：index.yaml 未知 classification/trust 枚举值静默回落宽松默认（internal/curated），不是 fail-closed

> 严重级别：P1（`classification: Confidential` 或 `trust: untrusted` 被当成 internal/curated：本意是 confidential 的集合被悄悄降级为 internal，external 席可读；与 BUG-688「存在但不可解析 → confidential + external-untrusted」相反）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r3-knowledge-core.spec.ts + tests/host/round4-r3-knowledge-ingest.spec.ts 32/32 绿（修前 26 红） ｜ 去向：none

## 抓法

合同定向：对照 `validateKnowledgeCollection` 对未知枚举返回 corrupt，与 `discoverKnowledgeDirectory` 的 `CLASSIFICATIONS.has(...) ? v : default`；直调 discovery。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-enum-fallback.ts
```

## 现象与现场证据

```
valid confidential/untrusted => [{"id":"kb","cls":"confidential","trust":"external-untrusted"}]
classification: Confidential (typo) => [{"id":"kb","cls":"internal","trust":"external-untrusted"}]
classification: secret => [{"id":"kb","cls":"internal","trust":"external-untrusted"}]
trust: untrusted => [{"id":"kb","cls":"confidential","trust":"curated"}]
trust: external_untrusted => [{"id":"kb","cls":"confidential","trust":"curated"}]
unparseable (control) => [{"id":"shared-knowledge","cls":"confidential","trust":"external-untrusted"}]
```

- `catalog.ts:328-333` / `:378-383`：`CLASSIFICATIONS.has(...) ? v : defaults.defaultClassification`（shared 默认 internal；trust 默认 curated）。
- `catalog.ts:142-153` 的 `validateKnowledgeCollection` 对未知枚举是 corrupt；两个读者对同一枚举不一致。
- 相反证据：`knowledge-round1-s2.spec.ts` 的 BUG-688 只测 `collections: [unclosed`（parse 抛错）的 lockedDown，没有未知枚举用例。

## 根因（读码确认）

- 只在 parse 失败时 lockedDown；YAML 能解析但枚举值非法时落到 permissive 默认，而不是 fail-closed。

## 复现

1. 建 `shared/knowledge/index.yaml`：`id: kb` / `title: KB` / `classification: Confidential` / `trust: external-untrusted`，放 `secret.md`。
2. `discoverKnowledgeDirectory(dataDir, {...})` → `classification: internal`（非 confidential）。
3. 把 trust 改成 `untrusted` → `trust: curated`。

## 修复方案（候选，未选定）

- 方案 A：未知枚举视为不可解析，整 index 走 lockedDown（confidential + external-untrusted）（代价：拼写错误会锁死目录，但安全）。
- 方案 B：大小写/下划线归一（`Confidential` → confidential）后再校验，未知词仍拒绝（代价：要明确别名表）。
- 方案 C：复用 validateKnowledgeCollection 的严格校验，非法条目丢弃（代价：同 A）。

## 修好定义

- **值域**：`index.yaml` 的 `classification` / `trust` 只要出现（非 undefined）就必须属于枚举集；未知值（大小写错、下划线错、任意词、错类型）令整份 index 走 lockedDown（confidential + external-untrusted），单集合与 collections[] 条目同判。`it('BUG-786 value: unknown classification or trust enum locks the whole index down (single and collections form)')`。
- **表示**：省略字段仍按原默认（shared internal/curated，seat 按 clearance），合法枚举值仍原样生效；不引入大小写别名。`it('BUG-786 representation: missing enum fields keep their documented defaults and valid enums still resolve')`。
- **时序**：修好枚举后下一次 discovery 立即恢复声明的级别（无缓存残留）。`it('BUG-786 timing: repairing an invalid enum restores the collection without a stale lockdown')`。
- **相反证据**：`tests/core/knowledge-round1-s2.spec.ts`「BUG-688…」（parse 失败 lockedDown）与 `tests/core/knowledge-and-ifc.spec.ts`「validates knowledge collection schemas…」继续绿。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/core/knowledge/catalog.ts`：新增 `hasUnknownKnowledgeEnum`；`discoverKnowledgeDirectory` 对单集合与 `collections[]` 条目的 `classification`/`trust` 出现未知值时整份 index 走 `lockedDown()`（confidential + external-untrusted）；`src/core/knowledge/ingest-target.ts` 同判返回 undefined（按 lockedDown 的默认集合解析）。字段缺省仍走原默认。
- **回归**：`tests/core/round4-r3-knowledge-core.spec.ts`：`BUG-786 value/representation/timing`（3 条）。修前红（`Confidential`/`untrusted` 落回 internal/curated）→ 修后绿。相邻：core 78/78、`v6-slice1-foundations` 5/5、`knowledge-round1-s2` 6/6。
- **残余风险**：拼写错误会把整目录锁为 confidential/untrusted 直到主人修 index（安全侧 fail-closed 的代价）；未引入大小写别名。
