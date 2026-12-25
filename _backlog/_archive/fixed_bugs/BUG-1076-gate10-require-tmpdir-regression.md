---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M6]
---

# BUG-1076：Gate 10 AST 改写退化——`const o = require('node:os')` / 动态 import 的 `o.tmpdir()` 不再被拦

> 严重级别：P2（门禁自身假绿；`BUG-1013` 的「AST 替代易绕过正则」修复把旧正则会拦的常见写法改没了）｜发现：2026-12-25（Round-8 对抗审计 · r8-r7-regression）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
直接调用导出的 `scratchPathProblems([{ path, text }])`，对同一段「调 os.tmpdir」的代码换导入写法：静态 import / `require` / 动态 import / 别名解构。

## 现象与现场证据
```
$ pnpm exec tsx runtime/tmp/scratch/round8/r8-r7-regression/probe-gate10-require.ts
staticImport ["... calls os.tmpdir() — use tools/dev/tmp.ts ..."]
requireOs ["... calls os.tmpdir() — ..."]
requireDestructure ["... calls os.tmpdir() — ..."]
dynamicImport ["... calls os.tmpdir() — ..."]
requireAlias []
dynamicAlias []
requireDestructureAlias []
importAlias ["... calls os.tmpdir() — ..."]
oldRegex true
```
`requireAlias` = `const o = require('node:os'); console.log(o.tmpdir())`；`dynamicAlias` = `const o = await import('node:os'); console.log(o.tmpdir())`；`requireDestructureAlias` = `const { tmpdir: t } = require('node:os'); console.log(t())`——旧 `/\btmpdir\s*\(\s*\)/` 全部命中，新 AST 返回 `[]`。

## 根因（读码确认）
`checks/gates/safety-isolation.ts:304-360` 的 `scanScratchAst` 的 `collectImports` 只遍历 `ImportDeclaration`；`require('node:os')`、`await import('node:os')` 得到的别名没有进入 `osBindings`/`tmpdirBindings`。`tmpdirCall` 的判定要求 `ts.isIdentifier(callee) && tmpdirBindings.has(callee.text)` 或 `osBindings.has(callee.expression.text)`；`o.tmpdir()` 两者都不满足。旧实现（`0c6376e`）在 `scratchPathProblems` 用 `/\btmpdir\s*\(\s*\)/` 会命中。

## 复现
1. `import { scratchPathProblems } from './checks/gates/safety-isolation.ts'`。
2. `scratchPathProblems([{ path: 'tools/maintenance/example.ts', text: "const o = require('node:os')\nconsole.log(o.tmpdir())\n" }])` → `[]`。
3. 对照 `import { tmpdir } from 'node:os'; tmpdir()` → 返回 `calls os.tmpdir()...`。
4. `git show 0c6376e:checks/gates/safety-isolation.ts | grep tmpdir` 可见旧正则。

## 修复方案（候选，未选定）
- 方案 A：`collectImports` 补上 `require(...)`/`await import(...)`（含 `import('node:os')` 的 `.then` 解构）到 `osBindings`；或复用 Gate 2 已有的 `collectRawFsImports` 两遍 AST 扫描。代价：小-中。
- 方案 B：保留一条兜底正则：AST 之外对 `stripCodeComments` 后的文本再跑 `/\.?tmpdir\s*\(\s*\)/`；AST 用于消假阳，正则用于兜底，二者取并集（门禁宁可假阳不可假阴）。代价：小。
- 方案 C：直接查「任何名为 tmpdir 的调用，除非 callee 是本文件自己声明的非-os 函数」——用词法作用域符号表判断，而不是只认 import 绑定。代价：中。

## 修好定义
- 值域：`const o = require('node:os'); o.tmpdir()`、`await import('node:os')` 的 `o.tmpdir()`、`const { tmpdir: t } = require('node:os'); t()` 都被 Gate 10 报；静态 import / namespace / 别名仍报；`obj.tmpdir()` 的用户对象不报（保留原 safe 用例）。
- 表示：`scanScratchAst.collectImports` 识别 require/动态 import 的命名空间绑定与解构绑定；`moduleSpecifierOf` 归一 `await`/括号/as。
- 时序：不适用（静态 AST）。
- 相反证据：旧测试只列静态 import；新断言添加三种 require/dynamic 形态，原 `obj.tmpdir()` safe 用例保留。
- 升维：`require` 是运行时别名，需要 AST 绑定收集而不是正则；已在 AST 层。
- L1重构：`collectImports` 统一收集 static import/require/dynamic import 三种绑定到同一 os/path 集合。
