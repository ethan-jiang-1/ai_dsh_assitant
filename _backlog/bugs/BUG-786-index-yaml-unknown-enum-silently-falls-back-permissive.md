---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-786：index.yaml 未知 classification/trust 枚举值静默回落宽松默认（internal/curated），不是 fail-closed

> 严重级别：P1（`classification: Confidential` 或 `trust: untrusted` 被当成 internal/curated：本意是 confidential 的集合被悄悄降级为 internal，external 席可读；与 BUG-688「存在但不可解析 → confidential + external-untrusted」相反）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
