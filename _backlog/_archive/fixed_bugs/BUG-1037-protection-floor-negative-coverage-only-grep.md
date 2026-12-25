---
status: 已修
severity: P1
opened: 2026-12-25
source: gate
classes: [M1, M12]
---

# BUG-1037：「每道门都有负控覆盖」的 protection-floor 只是 grep 标识符，注释/字符串/正向调用都算覆盖

> 严重级别：P1（R7 新加的「负控覆盖地板」声称守住 `docs/testing.md §七`「负控是义务」；实现只做 `new RegExp('\\b<core>\\s*\\(').test(corpus)`，注释/字符串/正向调用都满足它）｜发现：2026-12-25（Round-8 对抗审计 · r8-test-oracles）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
把 `gateNegativeCoverageProblems` 的纯函数逐字复制到探针，喂只含 `// imaginaryGate17Problems()` 注释的 corpus、只含字符串字面量的 corpus、只做正向调用的 corpus，看三种都返回 `[]`。

## 现象与现场证据
`pnpm exec tsx runtime/tmp/scratch/round8/r8-test-oracles/probe-gate-negative-coverage.ts` 输出：

```
comment-only => []
string-only => []
positive-call-only => []
```

`tests/checks/protection-floor.test.ts:69-88` 的 `gateNegativeCoverageProblems` 在 `:79` 只有：

```ts
new RegExp(`\\b${core}\\s*\\(`, 'u').test(testCorpus)
```

测试标题（`:194`）是 `verifies every registered gate (1..16) has at least one core function exercised in tests/checks/*.test.ts`，但该正则不区分注释、字符串、import 之外的引用与正向断言（`expect(fooProblems(good)).toEqual([])` 也算）。

## 根因（读码确认）
`gateNegativeCoverageProblems` 的 `covered` 判定只有标识符存在性正则；没有 AST，也没有「该调用处于 `expect(...).toThrow/toBe(false)` 或 `problems.length>0` 的上下文」判定；甚至没有先剥离注释/字符串（`checks/test/lanes.ts` 已有 `stripNonCode`，这里没用）。`_backlog/ledgers/mistake-classes.md` 自己写着 M1 的已知缺口「`protection-floor` 不锁取样范围、不要求每门有负例」——这条测试声称补上了「每门有负例」，实际只补了「每门提到过名字」。

## 复现
1. `pnpm exec tsx runtime/tmp/scratch/round8/r8-test-oracles/probe-gate-negative-coverage.ts` → 三种 corpus 全 `[]`。
2. 读 `tests/checks/protection-floor.test.ts:79` 确认唯一判定就是那条 regex。
3. 想验证真实门：把 `checks/verify/run.ts` 里某个 gate 的核心名改成只在注释出现，即可继续绿（本审计未改仓库）。

## 修复方案（候选，未选定）
- 方案 A（推荐）：先用 `stripNonCode`（`checks/test/lanes.ts`）剥掉注释/字符串，再要求至少一处该核心函数调用处于「结果被断言为红」的上下文（同一 `it` 块内出现 `toThrow` / `toBe(false)` / `toContain(...)` / `length>0` 对问题数组的断言）；做不到上下文判定时，至少要求「该标识符出现在 `tests/checks` 的 `expect(` 附近 + 含负例字样的标题」。代价：需要写一个轻量 AST/括号窗口扫描。
- 方案 B：用运行时注册表把「负控覆盖」改为数据驱动：每个 gate 在 `gates.baseline.json` 里声明 `negativeTestFile` 路径，测试断言该文件存在且其中含对应 `it`；再补一个对 `run.ts` 新 gate 的 fail-closed 检查。代价：基线新增字段，要同步更新已冻结的 floor 基线。
- 方案 C（最小）：至少把 `testCorpus` 换成 `stripNonCode(corpus)`，并给本测试补一条「注释/字符串提及不满足」的负例；正向调用仍会漏。代价：低，但只堵一半。

## 修好定义
- 值域：注释提及、字符串字面量、仅正向断言（`.toEqual([])`）都不算负控覆盖；同一 `it` 块内调用核心且含 `toContain`/`toHaveLength(>0)`/`toThrow` 等非空断言才通过。`tests/checks/protection-floor.test.ts` 的新增三组 corpus 与真实 16 门全绿。
- 表示：先 `stripNonCode` 去注释/字符串，再按 `it/test` 块切分，块内同时匹配核心调用与负向断言。
- 时序：不适用（静态元测试）。
- 相反证据：旧实现只 grep 标识符，`protection-floor` 的既有「正向调用也算」用例已被新 corpus 替换；真实 16 门的既有负例都满足新规则（8 passed）。
- 升维：标识符存在性无法区分注释/字符串/正向调用；AST/块级断言上下文是这一元测试的最高可机械层。
- L1重构：`gateNegativeCoverageProblems` 统一 `stripNonCode` + 块级负向断言判定，新增 corpus 负例锁住。
