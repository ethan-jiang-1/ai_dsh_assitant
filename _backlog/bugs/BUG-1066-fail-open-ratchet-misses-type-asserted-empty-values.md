---
status: 排查中
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M4]
---

# BUG-1066：fail-open 棘轮不识别 `[] as T` / `[] satisfies T` / `[]!` 等带类型断言的空值

> 严重级别：P2（同一 fail-open 棘轮的另一处拼写缺口；`as` 是 TS 代码里写空数组/空对象的常见方式，且当前源码没有这种写法，是潜在缺口）｜发现：2026-12-25（Round-8 对抗审计 · r8-gate-meta）｜状态：排查中

## 抓法
`probe-failopen-2.ts` 六个变体喂 `collectFailOpenCollapses` → 全 0。

## 现象与现场证据
```
$ node --import tsx/esm runtime/tmp/scratch/round8/r8-gate-meta/probe-failopen-2.ts
if return cast -> 0 []
ternary cast -> 0 []
ternary satisfies -> 0 []
ternary non-null -> 0 []
if return generic call -> 0 []
ternary variable -> 0 []
```
即：`if (r.kind !== 'ok') return [] as string[]; return r.value`、`return r.kind === 'ok' ? r.value : ([] as string[])`、`([] satisfies string[])`、`[]!` 全 0 命中。

## 根因（读码确认）
`checks/gates/architecture-boundary.ts:1022-1031` 的 `emptyBranchText` 的 `unwrapParens` 只去括号；`AsExpression` 的 `getText()` 是 `[] as string[]`，不等于 `[]`，也不是字符串字面量，所以返回 `undefined`。`returnedEmptiesInStatement` 走同一函数。不剥 `AsExpression`、`SatisfiesExpression`、`NonNullExpression`、`TypeAssertion`。

## 复现
直接跑 `probe-failopen-2.ts`。再对照：同样文本把 ` as string[]` 删掉 → 1 个 hit。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`emptyBranchText` 里循环剥 `ParenthesizedExpression | AsExpression | SatisfiesExpression | NonNullExpression | TypeAssertionExpression` 后再判空。代价：约 6 行 + 2 个负例。
- 方案 B：用 `ts.TypeChecker` 判断表达式是否可静态求值为空字面量。代价：重，且 collector 目前不建 program。
- 方案 C：把 `[] as T` 纳入「白名单不豁免」的注释检查（反向要求 directive）。代价：与 A 等价但改在别处，不推荐。
