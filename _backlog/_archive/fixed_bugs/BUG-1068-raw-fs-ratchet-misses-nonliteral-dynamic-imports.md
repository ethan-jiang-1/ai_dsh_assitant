---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M3]
---

# BUG-1068：raw-fs 棘轮漏掉非字面量说明符的动态 `import()`、`module.require` 与 `import = require`

> 严重级别：P2（新棘轮的文档/测试都宣称「dynamic import() ... cannot bypass the ratchet」，但 `stringLiteralValue(node.arguments[0])` 只认字符串/无替换模板字面量；`const spec = 'node:fs'; await import(spec)` 或 ``import(`node:${'fs'}`)`` 就返回 `[]`）｜发现：2026-12-25（Round-8 对抗审计 · r8-gate-meta）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
`probe-rawfs-edge.ts` 把 `const spec='node:fs'; async function f(){return import(spec)}`、``import(`node:${'fs'}`)``、`module.require('node:fs')`、`import fs = require('node:fs')` 四条喂 `collectRawFsImports` → 全 `[]`（同一脚本的字面量 `import('node:fs')` 会命中）。

## 现象与现场证据
```
$ node --import tsx/esm runtime/tmp/scratch/round8/r8-gate-meta/probe-rawfs-edge.ts
type-only import -> [["Stats"]]
inline type specifier -> [["Stats"]]
two same imports -> [["existsSync","existsSync"]]
concat dynamic import -> []
template dynamic import -> []
module.require -> []
import-equals -> []
```

## 根因（读码确认）
`checks/gates/architecture-boundary.ts:917-930` 的 `stringLiteralValue` 只对 `StringLiteral`/`NoSubstitutionTemplateLiteral` 返回文本；`TemplateExpression` 返回 undefined。`module.require('node:fs')` 的 callee 是 `PropertyAccessExpression`，既不是 identifier `require` 也不在 `createRequireVars`；TS 的 `import fs = require('node:fs')` 是 `ImportEqualsDeclaration`，visit 没有对应分支。`const spec = 'node:fs'` 也没有常量传播。

## 复现
跑 `probe-rawfs-edge.ts`。或对 `{path:'packages/dsh-smart-assistant/src/host/x.ts', text:"const s='node:fs'; await import(s)"}` 调 `rawFsImportRatchetProblems({sources, baseline:{}})` → `[]`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：把 `leadingStaticString`（本文件 31-42 行已有，能折叠 `+` 常量）抽成共享的 `evalStaticString`，`import()`/`require()` 的实参用它求值；同时把 `module.require` 的 PropertyAccessExpression 与 `ImportEqualsDeclaration`（moduleReference 为 ExternalModuleReference 且 expression 为 node:fs）纳入 visit。代价：约 20 行 + 3 个负例。
- 方案 B：用 `ts.TypeChecker` 解析 `import()` 的模块说明符符号再判定。代价：collector 需建 program，重且慢。
- 方案 C：仅把「非字面量说明符」作为必须带 directive 的告警（宁可假红）。代价：误报多。

## 修好定义
- 值域：`const spec='node:fs'; await import(spec)`、``import(`node:${'fs'}`)``、`module.require('node:fs')`、`import fs = require('node:fs')` 均命中；字面量静态 import/动态 import 原命中。`tests/checks/v2-gates.test.ts` 的 rawFsImportRatchetProblems 用例新增 4 种 bypass。
- 表示：`staticStringValue` 折叠字符串字面量、无替换模板、模板表达式、`+` 拼接与 const 绑定；同时识别 `module.require` 与 ImportEqualsDeclaration。
- 时序：不适用（静态 AST）。
- 相反证据：旧测试只列字面量动态 import/createRequire；没有断言变量说明符应放行。
- 升维：需要常量传播；AST 静态求值是这层 gate 能做的最高层。
- L1重构：抽 `staticStringValue` 统一求值，raw-fs collector 复用同一 import 形式表。
