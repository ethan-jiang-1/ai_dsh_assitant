---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M12]
---

# BUG-1074：host-tool-contract-inventory 的「100% 登记」是只认单引号 + name-first 的源码正则，换写法的新工具不可见

> 严重级别：P2（`host-tool-contract-inventory.spec.ts` 声称「accounts for 100% of host defineTool() registrations」，但 `discoverDeclaredHostToolNames()` 只用一条正则，要求 `defineTool({` 后紧接 `name:`、值用单引号、名字 `[a-z0-9_]+`；新工具若写成 `defineTool({ description, name: "foo" })` 或先写其他键，`declaredNames` 不变、仍等于 `expectedAll`，测试绿）｜发现：2026-12-25（Round-8 对抗审计 · r8-test-oracles）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
把 `discoverDeclaredHostToolNames` 的正则表达式复制到探针，分别喂 `defineTool({ name: 'new_tool', ... })`、`defineTool({ name: "new_tool", ... })`、`defineTool({ description: 'x', name: 'new_tool' })`，看后两种返回 `[]`。

## 现象与现场证据
```
single-quote name-first: ["new_tool"]
double-quote name-first: []
reordered keys: []
```

## 根因（读码确认）
`tests/host/host-tool-contract-inventory.spec.ts:40-51` 的 `discoverDeclaredHostToolNames` 用 `src.matchAll(/defineTool\(\{\s*name:\s*'([a-z0-9_]+)'/gu)` 扫 host 目录 `.ts` 文本（`:46`）。它既不解析 AST，也不读取运行时 `ctx.tools` 的完整注册表（测试后文用 `ctx.tools.get(name, agent)` 逐个查，但那只查 `expectedAll` 的 11 个名字）。`:54-57` 的 `expectedAll` 是硬编码的。

## 复现
1. `pnpm exec tsx runtime/tmp/scratch/round8/r8-test-oracles/probe-host-tool-regex.ts`
2. 或在 host 源里加一个 `defineTool({ description: 'x', name: "probe_tool" })`，跑 `pnpm exec tsx checks/test/run.ts --lane spec host-tool-contract-inventory --quiet`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：改用 AST（`ts.createSourceFile` + 遍历 CallExpression）或运行时的 `ctx.tools.getAll(agent)` 全量枚举（union of all seats' tools）与 `expectedAll` 比较；格式无关，也能发现「新增但未登记」。
- 方案 B：保留正则，但用 `stripNonCode` + 容忍引号/顺序（`/defineTool\s*\(\s*\{[\s\S]*?\bname\s*:\s*['"]([a-z0-9_]+)['"]/`）并把 `expectedAll` 从代码注册表导出。代价：正则仍脆。
- 方案 C（最小）：在 `expectedAll` 旁边加一条注释「新增 defineTool 必须同步本清单」，并加 `discoverDeclaredHostToolNames` 的负例（双引号/重排键各一条）。

## 修好定义
- 值域：`defineTool({ name: 'x' })`、双引号 name、先写其它键再 name 都被 AST 发现；单引号 name-first 仍发现。
- 表示：`ts.createSourceFile` 遍历 CallExpression `defineTool` 的对象字面量 name 属性。
- 时序：不适用（静态 AST）。
- 相反证据：旧 `matchAll(/defineTool\(\{\s*name:\s*'...'/)` 只认单引号+name-first；新 AST 发现同一 11 个工具（测试 `accounts for 100% ...` 通过）。
- 升维：正则绑定排版，AST 才是这一闭集盘点的最高层。
- L1重构：`discoverDeclaredHostToolNames` 改 AST，新增工具无论排版都会进入 `expectedAll` 对比。
