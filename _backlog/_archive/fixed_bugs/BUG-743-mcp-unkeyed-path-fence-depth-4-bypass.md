---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-743：MCP 参数值路径围栏在嵌套深度 >4 时静默放弃：`{meta:{x:{y:{z:{w: ~/.ssh/id_rsa}}}}}` 放行

> 严重级别：P1（安全合同要求按参数值识别本地位置、不依赖键名；深度 5 的同一路径直接绕过凭据段/控制面/写围栏（浅层同样值会被 DENY））｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r3-arg-depth-fences.spec.ts` 3/3 绿（修前 3/3 红）· `ifc-unkeyed-path-fences` 4/4 · `ifc-and-calc` 29/29 绿 ｜ 去向：none

## 抓法

合同定向探索：同一 policy-allowed 的 `mcp__filesystem__read_file`，只把同一 `~/.ssh/id_rsa` 值从顶层键挪进更深层对象，对比 `extractUnkeyedPathCandidates` 与 `checkHardGuardSync` 的判定。探针：`runtime/tmp/scratch/round3/security-audit/probe.ts` 第 1 段。

## 现象与现场证据

- 实跑：
  ```
  extractUnkeyedPathCandidates(shallow)= [ '…/env/home/.ssh/id_rsa' ]
  extractUnkeyedPathCandidates(deep)= []
  guard shallow mcp filesystem read_file -> DENIED
  guard deep    mcp filesystem read_file -> ALLOWED
  policy allows filesystem tool? true
  ```
- 读码 `core/ifc/paths.ts:498-520`：`extractUnkeyedPathCandidates(args, maxDepth = 4)` 的 `walk` 开头 `if (depth > maxDepth) return`，深度用尽就静默停止收集；`core/ifc/guard.ts:480-486` 用它做 5a/5a-2/5b/5c/5d 的值驱动路径围栏。
- 深度按对象层级累加：顶层 args 是 depth 0，值 `meta.x.y.z.w` 恰好在 depth 5 被丢弃。

## 根因（读码确认）

- 围栏的「按值不按键名」承诺（`docs/contracts/security.md:28`）在遇到任意嵌套结构时被硬编码的递归深度截断，且截断是静默 fail-open（没有「无法分析 → 拒绝」的兜底）。
- MCP 工具 schema 属于伴生插件，嵌套深度不受本仓控制；`extractUnkeyedPathCandidates` 的默认 4 是脆弱的隐式上限。

## 复现

1. `node --import tsx/esm runtime/tmp/scratch/round3/security-audit/probe.ts`（第 1 段）
2. 同一 `sshPath`：`{target_file: sshPath}` → DENIED；`{meta:{x:{y:{z:{w:sshPath}}}}}` → ALLOWED。
3. 最小调用：`checkHardGuardSync(ctx('cabinet-general'), 'mcp__filesystem__read_file', deep)` 返回 undefined（放行）。

## 修复方案（候选，未选定）

- 方案 A：遍历不设深度上限，改用节点/字节预算；预算耗尽时 fail-closed（视为可疑路径拒绝）而非静默跳过（代价：需定预算并补测试）。
- 方案 B：深度用尽时把该子树记为「未分析」→ 直接拒绝/问询，绝不继续走后续围栏（代价：可能误伤深层合法嵌套）。
- 方案 C：对深度 >N 的参数整份拒绝并要求主人显式 tool-policies 豁免（代价：更严）。

## 修好定义

- 值域：同一 path 值放在顶层 / 嵌套对象 / 嵌套数组的任意深度都必须被抽取并 fence；遍历改节点预算 `ARG_WALK_NODE_BUDGET=20_000`（无递归深度上限）；预算耗尽时 `scan*` 返回 `truncated:true`，`checkHardGuardSync` 直接返回 fail-closed 拒绝（不再静默跳过）。`tests/core/round3-r3-arg-depth-fences.spec.ts` 的 `it('BUG-743 deep unkeyed path value is fenced exactly like the shallow one')` 与 `it('exhausted walk budget reports truncated so callers fail closed')`。
- 表示：同一语义的路径拼写（浅层键 / 任意未枚举键 / 深层对象值）同一判定；数组元素同判；业务串（`/graphql`、`D-99`）仍不误伤（unkeyed 白名单仍只对存在路径生效）。
- 时序：guard 为纯同步函数，无状态；同一调用内浅层与深层都走同一 `scanUnkeyedPathCandidates` 结果。
- 相反证据：`tests/core/ifc-unkeyed-path-fences.spec.ts`（BUG-663 值驱动围栏）继续绿；`tests/core/ifc-and-calc.spec.ts` 29/29 绿。

## 修复落地（2026-12-21）

- 变更：`core/ifc/paths.ts` 的 `extractUnkeyedPathCandidates` 改走 `scanUnkeyedPathCandidates`（BFS + `ARG_WALK_NODE_BUDGET`，无深度上限，返回 `{values,truncated}`）；`core/ifc/guard.ts` 在 `unkeyedScan.truncated` 时 fail-closed 拒绝，并把 `extractUrlArgs` 也换成 `scanUrlArgs`。
- 回归：`tests/core/round3-r3-arg-depth-fences.spec.ts` 3/3（修前 3/3 红 → 修后绿）；`ifc-unkeyed-path-fences` 4/4、`ifc-and-calc` 29/29 绿。
