---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-820：`scaffoldSeatFiles` 写出的 `$schema` 相对路径少一层 `..`（指向不存在的 `packs/schema/…`）

> 严重级别：P2（脚手架生成的 seat.yaml `$schema` 指向不存在的文件，编辑器/schema 校验失效；默认 pack 的 seat.yaml 用正确 4 层 `../../../../schema/seat.schema.json`）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r6-*.spec.ts 31/31 绿（修前 24 红） ｜ 去向：none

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

## 修好定义

- **值域**：`<root>/schema/seat.schema.json` + `<root>/packs/mypack` 下 `scaffoldSeatFiles` 写出的 `$schema` 从 seat.yaml 所在目录 resolve 后等于真实的 `<root>/schema/seat.schema.json` 且存在。→ `tests/core/round4-r6-roster-config.spec.ts` 的 `BUG-820 值域: the scaffolded seat.yaml $schema resolves to the real schema file`。
- **表示**：更深层 pack 布局（`<root>/nested/deep/packs/mypack`）相对路径仍正确；schema 文件不存在时仍不写 `$schema` 行。→ 同文件 `BUG-820 表示: deeper pack layouts resolve via the relative path too; absent schema omits the line`。
- **时序**：不适用——`scaffoldSeatFiles` 是一次性文件写入（`force` 覆盖语义未改），没有预算/锁/缓存/回滚状态；写完即按文件路径验证。
- **相反证据**：既有 `tests/core/cabinet-preview-and-scaffold.spec.ts`（5 tests）继续绿（无 schema 的 tmp 目录行为不变）。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/roster/scaffold.ts` 的 `$schema` 由硬编码 `../../../schema/seat.schema.json` 改为 `relative(dirname(seatYamlPath), schemaPath)`（统一 `/`），从 `advisors/<seatId>/seat.yaml` 到 `<root>/schema/seat.schema.json` 是 4 层 `..`。
- 回归：`tests/core/round4-r6-roster-config.spec.ts` 的 2 个 `BUG-820 …` it（修前红 → 修后绿）。修前 5 文件 24 红 / 7 绿，修后 31/31 绿；全量 core 57 files / 407 tests 绿，相邻 host 绿。
