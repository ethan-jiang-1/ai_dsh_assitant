---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M12]
---

# BUG-1072：CPU 预算接线断言是源码 `toContain('lowerProcessPriority()')`，删掉真实调用只留注释仍绿

> 严重级别：P2（R7 新增的 CPU 预算让路靠这些断言证明「每个重入口都调用了 lowerProcessPriority()」；但 7 个入口里任何一处删掉调用只留同名注释，断言仍绿）｜发现：2026-12-25（Round-8 对抗审计 · r8-test-oracles）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
对 7 个文件逐个把 `lowerProcessPriority()` 调用行替换成同名注释，再用测试里同一 `toContain` 表达式复算；另对 `run.ts` 把 `const priority = lowerProcessPriority()` 换成 `{ applied: false }` + 注释，检查 `toContain` 和 `--maxWorkers` 断言仍真。

## 现象与现场证据
```
checks/test/run.ts: baseline realCall=true mutated realCall=false mutated-toContain=true
checks/verify/typecheck.ts: ... mutated-toContain=true
checks/verify/run.ts: ... mutated-toContain=true
tools/maintenance/probe-gates.ts: ... mutated-toContain=true
checks/eval/run.ts: ... mutated-toContain=true
probes/cdp/webui-frozen-journeys.ts: ... mutated-toContain=true
probes/cdp/webui-ux-walk.ts: ... mutated-toContain=true
```

## 根因（读码确认）
`tests/checks/cpu-budget.test.ts:202-233` 做的是 `expect(runner).toContain('lowerProcessPriority()')`、`for (const rel of [...6 files]) expect(source).toContain('lowerProcessPriority()')`、`toContain("Reflect.deleteProperty(childEnv, 'VITEST_MAX_WORKERS')")`、`indexOf('args.push(...)')` 与 `indexOf('--coverage')` 的先后顺序。这些是源码文本断言：删掉调用/把调用改成注释或字符串，`toContain` 仍真；它不证明运行时真的降权或真的传了 `--maxWorkers`。同文件有一条真子进程优先级测试（`:241-281`），但只覆盖 `checks/test/run.ts` 一条入口。

## 复现
1. `pnpm exec tsx runtime/tmp/scratch/round8/r8-test-oracles/probe-cpu-wiring-substring.ts`
2. 或手工：把 `checks/verify/typecheck.ts:156` 的 `lowerProcessPriority()` 改成 `// lowerProcessPriority()`，跑 `pnpm exec tsx checks/test/run.ts --lane checks cpu-budget --quiet`，仍绿。

## 修复方案（候选，未选定）
- 方案 A（推荐）：把每个入口的 `lowerProcessPriority()` 调用抽成导出的 `yieldPriority()` 并允许注入 `PriorityOps`，测试直接断言 `setPriority` 被调用一次；或用各入口暴露的 `--dry-run`/纯 `parse` 导出，测试走一遍 `main` 之前的分支。
- 方案 B：给 7 个入口都加一条真实子进程测试：在子进程里 `expect(os.getPriority(0)).toBeGreaterThanOrEqual(10)`（`:241-281` 已有此形态）。代价：6 个新增子进程。
- 方案 C（最小）：把 `toContain` 改成「去掉注释与字符串后的 AST 调用存在」判定（`stripNonCode` + 检查 `lowerProcessPriority` 是 CallExpression）。代价：低，仍不证明运行时。

## 修好定义
- 值域：`callsFunction(source, 'lowerProcessPriority')` 仅对真实 CallExpression 为真；注释/字符串里的同名文本为假；7 个入口逐一检查。
- 表示：`ts.createSourceFile` AST 找 Identifier callee 的 CallExpression。
- 时序：不适用（静态 AST）。
- 相反证据：旧断言是 `toContain('lowerProcessPriority()')` 文本子串；新断言替换之，保留 `--maxWorkers` 顺序与 `VITEST_MAX_WORKERS` 删除断言。
- 升维：文本子串会被注释/字符串骗过；AST 调用节点是这一静态断言的最高层。
- L1重构：`callsFunction` 统一 AST 调用判定，7 个入口同一检查。
