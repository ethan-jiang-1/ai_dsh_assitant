---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-820：`scaffoldSeatFiles` 写出的 `$schema` 相对路径少一层 `..`（指向不存在的 `packs/schema/…`）

> 严重级别：P2（脚手架生成的 seat.yaml `$schema` 指向不存在的文件，编辑器/schema 校验失效；默认 pack 的 seat.yaml 用正确 4 层 `../../../../schema/seat.schema.json`）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

路径解析：造 repo 形状 `<root>/schema/seat.schema.json` 与 `<root>/packs/mypack/`，调 scaffoldSeatFiles 后 resolve `$schema`。

```
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-scaffold-schema-path.ts
```

## 现象与现场证据

```
scaffold kind = ok
first line: $schema: ../../../schema/seat.schema.json
resolved target: .../packs/schema/seat.schema.json
target exists? false (expected: .../schema/seat.schema.json)
```

- `core/roster/scaffold.ts:188-192`：schemaPath 用 `resolve(packDir,'..','..','schema',...)` 存在，但 `serializedSeat` 写 `$schema: ../../../schema/seat.schema.json`（seat.yaml 在 `<packDir>/advisors/<seatId>/`，需要 4 层）。
- 相反证据：默认 pack 的 seat.yaml 用 4 层；`cabinet-preview-and-scaffold.spec.ts:195-260` 的 tmp 目录没有 schema 文件，不触发该分支。

## 根因（读码确认）

- `$schema` 相对路径硬编码少一层 `..`；未用 `relative(dirname(seatYamlPath), schemaPath)` 生成。

## 复现

1. 造 `<root>/schema/seat.schema.json` 与 `<root>/packs/mypack/`。
2. `scaffoldSeatFiles({packDir:<root>/packs/mypack, id:'analyst', displayName:'Analyst'})`。
3. 读 `advisors/analyst/seat.yaml` 第一行 `$schema: ../../../schema/seat.schema.json`；resolve 后 `<root>/packs/schema/seat.schema.json` 不存在。

## 修复方案（候选，未选定）

- 方案 A：改成 `../../../../schema/seat.schema.json` 或用 relative(...) 生成（代价：极小）。
- 方案 B：不再写 `$schema` 行（代价：失去编辑器 schema 提示）。
- 方案 C：scaffoldPackDirectory 时把 schema 复制进包（代价：包体积/单源重复）。
