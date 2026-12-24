---
status: 排查中
severity: P1
opened: 2026-12-25
source: gate
classes: [M1, M12]
---

# BUG-1014：`it.each` 等链式调用的 `{ retry: N }` 逃过禁 retry 静态守卫，失败重试后整轮报绿

> 严重级别：P1（`docs/testing.md` §八「全层禁 retry」被链式 TestAPI 绕过；实测第一次断言失败、retry 后通过，整轮 exit 0）｜发现：2026-12-25（Round-8 对抗审计 · r8-gate-meta）｜状态：排查中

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
