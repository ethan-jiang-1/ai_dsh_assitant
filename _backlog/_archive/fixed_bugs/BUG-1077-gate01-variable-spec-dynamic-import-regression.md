---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M6]
---

# BUG-1077：Gate 1 AST 改写退化——变量/模板动态 import 的 `@deepseek-ai/*` 不再被拦

> 严重级别：P2（core 纯性门禁 `src/core` 零 `@deepseek-ai/*` 导入在「先赋字符串再动态 import / require」写法上假绿；`git show 0c6376e` 的旧字符串正则会拦）｜发现：2026-12-25（Round-8 对抗审计 · r8-r7-regression）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
对 `corePurityAndSeatHardcodingProblems({ coreSources: [{ path, text }], runtimeSources: [] })` 喂同一语义的 6 种写法（字面量 import / 字面量动态 import / 变量动态 import / 变量 require / 模板动态 import / 拼接表达式）。

## 现象与现场证据
```
$ pnpm exec tsx runtime/tmp/scratch/round8/r8-r7-regression/probe-gate01-variable-spec.ts
literalImport ["... imports @deepseek-ai/* — src/core must remain 100% DSH-independent"]
literalDynamic ["... imports @deepseek-ai/* — ..."]
variableDynamic []
variableRequire []
templateDynamic []
constExpr ["... imports @deepseek-ai/* — ..."]
```
对应源码：`variableDynamic` = `const spec = '@deepseek-ai/dsh-agent'; await import(spec)`；`variableRequire` = 同 spec + `require(spec)`；`templateDynamic` = `` await import(`${spec}`) ``。旧正则会在第 1 行（字符串字面量）命中，现在整段放行。

## 根因（读码确认）
`checks/gates/architecture-boundary.ts:59-130` 的 `hasDeepseekAiModuleRef` 只在 import/require 调用处看 `leadingStaticString(arg)`：Identifier 与带表达式的模板字面量都返回 `undefined`（`templateExpression` 只返回 `head.text`；`${spec}` 的 head 是空串）。字面量 `'@deepseek-ai/...'` 赋值给变量后，这个字符串本身不再被任何规则扫描（旧实现是全文正则）。`checkExpr` 也没有对 `TemplateExpression` 的 span 或字符串常量做数据流跟踪。

## 复现
1. `corePurityAndSeatHardcodingProblems({ coreSources: [{ path: 'packages/dsh-smart-assistant/src/core/x.ts', text: "const spec = '@deepseek-ai/dsh-agent'\nawait import(spec)\n" }], runtimeSources: [] })` → `[]`。
2. 换 `await import('@deepseek-ai/dsh-agent')` → 返回 `imports @deepseek-ai/*`。
3. `git show 0c6376e:checks/gates/architecture-boundary.ts | sed -n 33,42p` 可见旧 `/['"]@deepseek-ai\/[^'"]+['"]/`。

## 修复方案（候选，未选定）
- 方案 A：`hasDeepseekAiModuleRef` 除 import 调用外，补一遍「字符串字面量/模板字面量 head 以 `@deepseek-ai/` 开头」的全文扫描（等同于旧正则的兜底），AST 只用于消注释假阳。代价：小。
- 方案 B：做轻量常量传播：收集 `const x = <静态字符串>`（含拼接/模板），对 `import(x)`/`require(x)`/`import.meta.resolve(x)` 的实参解析到常量后判前缀；同时在 `checkExpr` 处理 `TemplateExpression` 的所有 span 与 `BinaryExpression` 两侧。代价：中。
- 方案 C：拒绝任何无法静态判定的动态 `import()`/`require()` 实参（fail-closed），对 core 目录尤其合理。代价：小。

## 修好定义
- 值域：`const spec='@deepseek-ai/dsh-agent'; await import(spec)`、`require(spec)`、``await import(`${spec}`)`` 都命中；字面量 import 原命中。
- 表示：`hasDeepseekAiModuleRef` 的 visit 增加字符串字面量/无替换模板前缀兜底（`@deepseek-ai/`），不再只依赖调用点 `leadingStaticString`。
- 时序：不适用（静态 AST）。
- 相反证据：旧测试只覆盖字面量 import；旧实现无变量 specifier 用例。
- 升维：调用点实参求值看不到被赋值的字面量；AST 字符串字面量兜底是当前最高层。
- L1重构：把 `@deepseek-ai/` 字符串字面量扫描与 import/require 调用检查合并在同一 visit。
