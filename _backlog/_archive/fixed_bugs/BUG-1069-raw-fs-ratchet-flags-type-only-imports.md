---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M3]
---

# BUG-1069：raw-fs 棘轮把 `import type` / 内联 `type` 说明符当作真实 `node:fs` 导入（假红）

> 严重级别：P2（新棘轮是「锁增量」的守卫；类型导入不产生运行期 FS 能力，不是 M3 路径围栏的绕过面。把类型导入也算 offender 会让合法的类型收敛/重构直接红，且基线里会写入一条假 offender）｜发现：2026-12-25（Round-8 对抗审计 · r8-gate-meta）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
`probe-rawfs-edge.ts` 喂 `import type { Stats } from 'node:fs'` 和 `import { type Stats } from 'node:fs'` → 两者都产出 `names: ["Stats"]`，`rawFsImportRatchetProblems` 会报 `imports Stats from node:fs outside a boundary owner`。

## 现象与现场证据
```
$ node --import tsx/esm runtime/tmp/scratch/round8/r8-gate-meta/probe-rawfs-edge.ts
type-only import -> [["Stats"]]
inline type specifier -> [["Stats"]]
```
（第一、二行是假红；第三行是重复名字导致 fingerprint 漂移；后四行见 BUG-1068。）

## 根因（读码确认）
`checks/gates/architecture-boundary.ts:802-814` 的 `nodeFsImportBindings` 只看 `clause.name` / `namedBindings` 的名字，没有 `if (clause.isTypeOnly) return []`，也没有跳过 `element.isTypeOnly`；`:912-914` 的 `collectRawFsImports` 对 import 声明一律 `names.push(...)`。静态 import 是唯一没有做 type-only 过滤的路径。

## 复现
跑 `probe-rawfs-edge.ts`。或直接对一条含 `import type { Stats } from 'node:fs'` 的 `SourceFileInput` 调 `rawFsImportRatchetProblems({sources, baseline:{}})` → 1 条问题。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`nodeFsImportBindings` 开头 `if (stmt.importClause?.isTypeOnly) return []`，named elements 里 `if (element.isTypeOnly) continue`；`export type ... from 'node:fs'` 同理跳过。代价：约 4 行 + 2 个负例。
- 方案 B：只对 value-position 的符号使用 `checker`/`isTypeOnlyAlias` 判定。代价：重。
- 方案 C：把 type-only 也算「offender 但豁免」写进 baseline。代价：把假红制度化，不推荐。

## 修好定义
- 值域：`import type { Stats } from 'node:fs'`、`import { type Stats } from 'node:fs'` 不再计入；值导入（含 namespace/别名）仍计入。`tests/checks/v2-gates.test.ts` 的 rawFsImportRatchetProblems 用例新增两条 type-only 断言。
- 表示：`importClause.isTypeOnly` 与 `element.isTypeOnly` 跳过；`export type` 同理。
- 时序：不适用（静态 AST）。
- 相反证据：旧 collector 没有 type-only 分支；无旧测试要求 type-only 被报。
- 升维：类型导入不产生运行时 FS 能力，只能看 AST 的 isTypeOnly 标志。
- L1重构：`nodeFsImportBindings` 统一跳过 type-only，export 分支同判。
