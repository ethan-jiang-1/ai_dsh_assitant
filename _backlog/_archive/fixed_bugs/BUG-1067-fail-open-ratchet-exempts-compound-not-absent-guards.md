---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M4]
---

# BUG-1067：复合条件 `kind !== 'ok' && kind !== 'absent'` 被整类豁免，空返回/undefined 分支不再被棘轮看见

> 严重级别：P2（新棘轮的注释把这种复合条件解释为「separates corrupt from absent (fail-closed guard)」，但「guard」只有分支 throw/quarantine/非空返回时才成立；若分支 `return undefined`/`return []` 就是纯折叠。活体站点 `routine-coordinator.ts:494` 不被看见，`v2-gates.test.ts:498-503` 还把这种形状列为「NOT flagged」的安全样例）｜发现：2026-12-25（Round-8 对抗审计 · r8-gate-meta）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
`probe-compound-guard.ts` 对全量源码跑 `collectFailOpenCollapses`，确认 494 行不在 65 个命中里；再读 `testsReadResultOk` 确认是整类 skip。

## 现象与现场证据
```
$ node --import tsx/esm runtime/tmp/scratch/round8/r8-gate-meta/probe-compound-guard.ts
total hits 65
hit near 494: { file: '.../host/routine-coordinator.ts', line: 495, empty: '[]', ... }
line 494:     if (loaded.kind !== 'ok' && loaded.kind !== 'absent') return undefined
```
（494 行本身没有 hit；495 行是三元，在基线里。）

## 根因（读码确认）
`checks/gates/architecture-boundary.ts:1072-1082` 的 `testsReadResultOk` 在 `&&` 分支发现任一侧是 `kind !== 'absent'` 就 `return undefined`，这是整条 if 语句的判定结果；`collectFailOpenCollapses` 的 IfStatement 分支 `sense === undefined` → 不检查。它没有区分「branch throws/quarantines（安全）」与「branch returns undefined/[]（折叠）」。

## 复现
1. 跑 `probe-compound-guard.ts` → 494 行无 hit。
2. 把 494 行换成 `if (loaded.kind === 'ok' || loaded.kind === 'absent') {} else return undefined` 或 `if (loaded.kind !== 'ok') return undefined` → 命中（`returnedEmptiesInStatement` 能识别）。
3. `collectFailOpenCollapses([{path:'packages/.../src/host/x.ts', text:"function f(r:any){ if (r.kind !== 'ok' && r.kind !== 'absent') return [] }"}], '2026-12-25')` → `[]`（应为 1）。

## 修复方案（候选，未选定）
- 方案 A（推荐）：删掉 `testsReadResultOk` 里「见 `!== 'absent'` 就 undefined」的短路，让复合条件按普通 `&&` 语义返回 `not-ok`；`if` 分支已有 `returnedEmptiesInStatement`，`throw`/`quarantine` 调用不会命中，因此安全 guard 不会误报；只需更新 `v2-gates.test.ts:498-503` 的期望（那条测试本身锁了错行为）。代价：测试预期改动 + 检查现有 30 个复合 guard 无新增误报（实测只有 494 一个空返回）。
- 方案 B：保留短路，但在短路前先看 branch 是否含空 return：有则报，无（throw/quarantine）才跳过。代价：多写几行，语义更贴。
- 方案 C：把 494 行的 `return undefined` 改成 `throw new CabinetDomainError('CONFLICT', 409, ...)`（对齐 `toggleRoutine` 的 506 行）。代价：只修一个站点，新写的同类形状仍漏。

## 修好定义
- 值域：`if (r.kind !== 'ok' && r.kind !== 'absent') return undefined` 现在命中；`throw`/`quarantine` 的同类 guard 不命中；switch 的 absent/throw 仍安全。活体 `routine-coordinator.ts:494` 已改为显式 throw。`tests/checks/v2-gates.test.ts` 的「gate 2 failOpenCollapseRatchetProblems ...」将该形状从 safe 移入 flagged。
- 表示：`testsReadResultOk` 对 `&&` 的 `not-ok` 组合不再因出现 `!== 'absent'` 整类短路，只由分支是否返回空值决定。
- 时序：不适用（静态 AST）。
- 相反证据：旧测试把该形状列为 NOT flagged（锁了错行为），本修更新为 flagged；无产品合同要求「复合 guard 一律安全」。
- 升维：guard 是否 fail-closed 取决于分支行为而非条件形状，必须看分支内容。
- L1重构：删掉 `testsReadResultOk` 的 absent 特判，IfStatement 分支统一走 `returnedEmptiesInStatement`。
