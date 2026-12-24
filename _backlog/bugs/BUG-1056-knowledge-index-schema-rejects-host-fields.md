---
status: 排查中
severity: P2
opened: 2026-12-25
source: audit
classes: [M8, M12]
---

# BUG-1056：knowledge-index JSON Schema 把宿主自写的 `index.yaml` 字段 `untrustedFiles` / `fileSources` 判为非法

> 严重级别：P2（schema 被随包 `index.yaml` 的 `$schema` 引用、被文档称作「kept in sync by tests/core/schema-sync.spec.ts」；按它校验会把宿主自己写出的 provenance 字段判为错误，甚至「顺手删掉」可信度登记）｜发现：2026-12-25（Round-8 对抗审计 · r8-assets-docs）｜状态：排查中

## 抓法
把宿主会写出的 `index.yaml` 形状喂给随包 schema（ajv 2020-12）做结构校验。

## 现象与现场证据
`runtime/tmp/scratch/round8/r8-assets-docs/validate-index.mjs`（用仓库 `node_modules/.pnpm/ajv@8.20.0/.../ajv/dist/2020.js`）输出：

```
index.yaml after one untrusted ingest (host-written shape) => valid: false
   / must NOT have additional properties {"additionalProperty":"untrustedFiles"}
   / must NOT have additional properties {"additionalProperty":"fileSources"}
   ...
   / must match exactly one schema in oneOf {"passingSchemas":null}
multi-collection with per-entry untrustedFiles => valid: false
   /collections/0 must NOT have additional properties {"additionalProperty":"untrustedFiles"}
   /collections/0 must NOT have additional properties {"additionalProperty":"fileSources"}
```

被校验的「host-written shape」就是 `host-fs-gateway.ts:645-655` 的 `newDoc`：`{ id, title, description, classification, trust, untrustedFiles: [...], fileSources: {...} }`。

## 根因（读码确认）
`packages/dsh-smart-assistant/schema/knowledge-index.schema.json:25-38,43-58` 的 two oneOf 分支 `additionalProperties:false` 都没有 `untrustedFiles`/`fileSources`；但 `host/host-fs-gateway.ts:650-651` 新建 index.yaml 就写这两个字段，`:679,692,703` 追加，`:546` 读 `fileSources`，`core/knowledge/catalog.ts:474-477,542` 读 `untrustedFiles`；`docs/contracts/security.md:13`、`docs/contracts/data-model.md:17` 都写了它们。`tests/core/schema-sync.spec.ts:185-198` 只拿 `COLLECTION_KEYS` 比对 single 分支与 `$defs.collectionSpec`（collections[] item 没有键集比对），所以漏键被测试固化。

## 复现
`node runtime/tmp/scratch/round8/r8-assets-docs/validate-index.mjs`（需仓库 node_modules 的 ajv）；或读 `host-fs-gateway.ts:650-651` 后在 demo index.yaml 加 `untrustedFiles: [x.md]` 再用 schema 校验。

## 修复方案（候选，未选定）
- 方案 A：在两个 oneOf 分支的 `properties` 加 `untrustedFiles: {type: array, items:{type:string}}` 与 `fileSources: {type:object, additionalProperties:{type:string}}`，并把 schema-sync 测试补成逐分支键集比对。代价：小。
- 方案 B：把 index.yaml 的两个分支改为 `additionalProperties: true`（或删掉两个分支的键集限制）。代价：小，但失去对未知字段的约束。
