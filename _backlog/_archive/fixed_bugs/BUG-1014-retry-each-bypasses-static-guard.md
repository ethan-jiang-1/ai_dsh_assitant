---
status: 已修
severity: P1
opened: 2026-12-25
source: gate
classes: [M1, M12]
---

# BUG-1014：`it.each` 等链式调用的 `{ retry: N }` 逃过禁 retry 静态守卫，失败重试后整轮报绿

> 严重级别：P1（`docs/testing.md` §八「全层禁 retry」被链式 TestAPI 绕过；实测第一次断言失败、retry 后通过，整轮 exit 0）｜发现：2026-12-25（Round-8 对抗审计 · r8-gate-meta）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
给 `testDirectiveProblems` 与真实跑器喂 `it.each([1])('flaky %i', { retry: 2 }, fn)` 文本，对照普通 `it('x', { retry: 2 }, fn)`；在 `--root` 临时工作区实跑 `checks/test/run.ts --lane checks`。

## 现象与现场证据
- `checks/test/lanes.ts:450-455` 的 `retryOptRe` 只匹配 `\b(?:describe|suite|it|test)\s*\(`，看不到 `it.each([...])('title', { retry: 2 }, fn)` 这种选项对象在第二次调用里的形状。
- 临时工作区 `runtime/tmp/scratch/round8/r8-gate-meta/ws-retry-each` 的 `tests/checks/x.test.ts`：

  ```ts
  let n = 0
  it.each([1])('flaky %i', { retry: 2 }, () => { n += 1; expect(n).toBeGreaterThan(1) })
  ```

- 实跑（本卡建卡前已复跑）：

  ```
  $ node checks/test/run.ts --root runtime/tmp/scratch/round8/r8-gate-meta/ws-retry-each --lane checks --quiet
  ✓ test: 1 passed across 1 file(s) (checks=1) in 2.6s
  exit=0
  ```

- 同一文本 `testDirectiveProblems` 返回 `[]`；把 `.each([1])` 去掉、改成 `it('x', { retry: 2 }, fn)` 则返回 `["... forbids test-level retry (2) — fix the flake or diagnose with --repeat instead (docs/testing.md §八)"]`。

## 根因（读码确认）
`testDirectiveProblems` 的 retry 选项正则只允许 `it(`/`test(` 后紧跟 `(`。Vitest 的 `TestAPI` 是 chainable（`it.each(...)`、`it.concurrent(...)`、`test.for(...)` 都合法），选项对象 `{ retry: 2 }` 位于标题之后；`[^)]*` 也跨不过 `.each([...])` 的右括号。Vitest 4 里 `it.each([...])('x', { retry: 2 }, fn)` 是合法 API，且本次实测真的执行了 retry（第一次 `n=1` 断言失败，重试 `n=2` 通过）。

## 复现
1. 在临时 `--root` 工作区写 `tests/checks/x.test.ts`：`let n=0; it.each([1])('flaky %i', { retry: 2 }, () => { n+=1; expect(n).toBeGreaterThan(1) })`。
2. `node checks/test/run.ts --root <ws> --lane checks` → exit 0，输出 `1 passed`。
3. `testDirectiveProblems('tests/checks/x.test.ts', <该文本>)` 返回 `[]`；普通 `it('x', { retry: 2 }, fn)` 则返回违规。

## 修复方案（候选，未选定）
- 方案 A（推荐）：把 `retryOptRe` 改成对 CallExpression 的 AST 检查（照 `bugAnchoredTitleCount` 的 `rootedAtTest` 思路）：callee 链根是 `it`/`test`/`describe`/`suite`，任一参数是对象字面量且 `retry`/`retries` 为正整数即报。覆盖 `.each`/`.for`/`.concurrent`/`.only` 等所有链。代价：约 40 行 + 负例；无行为风险。
- 方案 B：运行时兜底：读 Vitest JSON 报告，若任何 assertion 的 retry 计数 > 0 就判红。代价：依赖报告字段，字段缺失时 fail-open，且是事后报红。
- 方案 C：只扩展 `retryOptRe` 允许 `.each(...)` 之后再找 `{retry:...}`。代价小，但 `test.for`/`.concurrent` 仍漏。

## 修好定义
- 值域：`it.each([1])('flaky', { retry: 2 }, fn)`、`test.concurrent(..., { retries: 3 })`、`{ retry: 1 as number }` 均报违规；`retry: 0` 与字符串字面量不报。`tests/checks/test-runner.test.ts` 的「flags .skip/.only/.todo/fit/xit ...」用例含新增断言。
- 表示：单/双引号、数字字面量、`as number` 断言、`it.each` / `test.concurrent` / `.for` 等链式 TestAPI 由 AST 根调用统一识别，不再依赖 `it(` 后紧跟 `(` 的文本形状。
- 时序：不适用（静态 AST 守卫，不涉及运行时时序）。
- 相反证据：既有用例只断言 `it('flaky', { retry: 2 }, fn)` 与 `vi.retryTimes(2)`，没有断言链式形式放行；新断言保留 `retry: 0` 的允许，无需改旧断言。
- 升维：正则看不到 `.each(...)` 的第二层调用，类型系统也无法拒绝运行时选项对象；AST 的 `rootedAtTestCall` 是最高可机械层。
- L1重构：复用 `bugAnchoredTitleCount` 的 AST 根调用遍历，`testDirectiveProblems` 统一对链式 TestAPI 的选项对象判 retry。
