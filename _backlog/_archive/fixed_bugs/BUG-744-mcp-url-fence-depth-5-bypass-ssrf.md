---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-744：MCP 参数 URL 围栏在嵌套深度 >5 时静默放弃：深层 `http://169.254.169.254/…` 跳过 SSRF 与机密外联检查

> 严重级别：P1（合同要求 DNS/SSRF 检查覆盖任意 `mcp__*` 工具参数里携带的 http(s) URL；把同一 URL 多包一层就 ALLOWED）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r3-arg-depth-fences.spec.ts` 3/3 绿（修前 3/3 红）· `ifc-unkeyed-path-fences` 4/4 · `ifc-and-calc` 29/29 绿 ｜ 去向：none

## 抓法

合同定向探索：同一 `mcp__filesystem__read_file`（policy 已允许），顶层 `url` 与深层嵌入 `meta.x.y.z.w.v` 各放同一 169.254.169.254 URL，对比 `extractUrlArgs` 与 `checkHardGuardSync`。探针：`runtime/tmp/scratch/round3/security-audit/probe.ts` 第 2 段。

## 现象与现场证据

- 实跑：
  ```
  extractUrlArgs(shallow)= [ 'http://169.254.169.254/latest/meta-data/' ]
  extractUrlArgs(deep)= []
  guard shallow mcp filesystem read_file (ssrf) -> DENIED
  guard deep    mcp filesystem read_file (ssrf) -> ALLOWED
  ```
- 读码 `core/ifc/paths.ts:540-557`：`extractUrlArgs` 的 `walk` 在 `depth > 5` 直接 return；`core/ifc/guard.ts` 用它给 SSRF Layer-2 DNS 检查和 `confidentialRead` 外联 URL 检查供数。
- 与 BUG-743 同属「值驱动围栏的隐式深度上限」，但 URL 路径的检查面不同（SSRF DNS / confidentialRead outbound URL），单独成卡。

## 根因（读码确认）

- 合同 `docs/contracts/security.md:1` 明写「同样的 DNS 检查覆盖任意 `mcp__*` 工具参数中携带的 http(s) URL」、`:29` 写「任何携带 http(s):// URL 参数的 mcp__* 工具同步硬拒」；`extractUrlArgs` 在深度 5 截断后，这两道检查都看不到这个 URL。
- 同样是静默 fail-open，而不是「分析不了就拒绝」。

## 复现

1. `node --import tsx/esm runtime/tmp/scratch/round3/security-audit/probe.ts`（第 2 段）
2. 对照 shallow 的 DENIED 与 deep 的 ALLOWED。
3. 最小调用：`extractUrlArgs({meta:{x:{y:{z:{w:{v:'http://169.254.169.254/'}}}}}})` 返回 `[]`。

## 修复方案（候选，未选定）

- 方案 A：去掉深度上限，改节点预算 + 预算耗尽 fail-closed（与 BUG-743 同一修法）。
- 方案 B：对任何「含字符串值但没解析出 URL」的深层子树做保守问询/拒绝（代价：误伤）。
- 方案 C：把 URL 抽取与路径抽取合并成一次遍历、同一预算（代价：改共享工具函数）。

## 修好定义

- 值域：同一 path 值放在顶层 / 嵌套对象 / 嵌套数组的任意深度都必须被抽取并 fence；遍历改节点预算 `ARG_WALK_NODE_BUDGET=20_000`（无递归深度上限）；预算耗尽时 `scan*` 返回 `truncated:true`，`checkHardGuardSync` 直接返回 fail-closed 拒绝（不再静默跳过）。`tests/core/round3-r3-arg-depth-fences.spec.ts` 的 `it('BUG-744 deep URL value is fenced exactly like the shallow one')` 与 `it('exhausted walk budget reports truncated so callers fail closed')`。
- 表示：同一语义的路径拼写（浅层键 / 任意未枚举键 / 深层对象值）同一判定；数组元素同判；业务串（`/graphql`、`D-99`）仍不误伤（unkeyed 白名单仍只对存在路径生效）。
- 时序：guard 为纯同步函数，无状态；同一调用内浅层与深层都走同一 `scanUnkeyedPathCandidates` 结果。
- 相反证据：`tests/core/ifc-unkeyed-path-fences.spec.ts`（BUG-663 值驱动围栏）继续绿；`tests/core/ifc-and-calc.spec.ts` 29/29 绿。

## 修复落地（2026-12-21）

- 变更：`core/ifc/paths.ts` 的 `extractUrlArgs` 改走 `scanUrlArgs`（BFS + 节点预算，无深度上限，返回 `{values,truncated}`）；`core/ifc/guard.ts` 用 `urlScan.values` 做 SSRF / confidentialRead 外联检查，`truncated` 时 fail-closed。
- 回归：`tests/core/round3-r3-arg-depth-fences.spec.ts` 3/3（修前 3/3 红 → 修后绿）；相邻 suite 全绿。
