---
status: 已修
severity: P2
opened: 2026-12-25
source: contract
classes: [M3, M5, M6]
---

# BUG-1075：`shared//commitments.md` / `shared/./commitments.md` 未识别为本地路径，绕开未键名 MCP 写围栏

> 严重级别：P2（与 R7 BUG-962 测试的 `sessionCwd=dataDir` 上下文同形；生产默认 cwd=deskDir 时该变体与正例都不被拦，故不构成新的生产暴露面，是修复值域/验收面的缺口）｜发现：2026-12-25（Round-8 对抗审计 · r8-r7-regression）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
用 `looksLikeLocalPath` 对同一路径的 `/`、`//`、`./` 写法对拍；再用真实 `checkHardGuardSync(ctx, 'mcp__notes__update', { ref: ... })`（未键名参数）看围栏是否触发；对照组用 `path`/`file_path` 键。

## 现象与现场证据
```
{"p":"shared/commitments.md","looks":true,"blocked":true}
{"p":"shared//commitments.md","looks":false,"blocked":false}
{"p":"shared/./commitments.md","looks":false,"blocked":false}
```
键名路径仍被拦（`{path: 'shared//commitments.md'}` blocked=true；`{ref: ...}` blocked=false）。

## 根因（读码确认）
`core/ifc/paths.ts:547-557` 的 `CABINET_RELATIVE_PATH_PREFIX_RE` 对 `commitments.md` 写的是 `shared[\\/]commitments\.md$`，要求 `shared` 后恰好一个分隔符；`shared//commitments.md` 与 `shared/./commitments.md` 在文件系统上解析为同一文件（`resolve` 归一），却通不过该正则；`looksLikeLocalPath`（`:562-577`）其余分支也不命中，于是 `scanUnkeyedPathCandidates` 直接不收这个值 → `guard.ts` 的 5a/5a-2/5d 围栏没有 fenceTarget → 放行。BUG-962 只给 `.json` 用了 `shared[\\/].+\.json$`（`//` 能命中）。

## 复现
1. `ctx` 同 BUG-962 测试（`sessionCwd: dataDir`、`mcp__notes__*` 允许）。
2. `looksLikeLocalPath('shared//commitments.md') === false`；`looksLikeLocalPath('shared/commitments.md') === true`。
3. `checkHardGuardSync(ctx, 'mcp__notes__update', { ref: 'shared//commitments.md', body: '{}' })` → `undefined`。
4. 换 `{ path: 'shared//commitments.md', ... }` → 被拦。

## 修复方案（候选，未选定）
- 方案 A：在 `looksLikeLocalPath` 开头先做一遍路径归一（`trimmed.replace(/[\\/]+/g,'/').replace(/\/\.\//g,'/')` 或 `posix.normalize`），再用归一后的值跑 `CABINET_RELATIVE_PATH_PREFIX_RE` / `CABINET_RELATIVE_CONTROL_FILE_RE`。代价：小。
- 方案 B：把 `commitments.md` 并入通用规则并允许任意分隔符重复（`shared[\\/]+`、`(?:[\\/]\.)*`），再用 `resolve()` 后的结果与 `shared/commitments.md` 比对。代价：小。
- 方案 C：在 guard 的未键名路径扫描里先 `resolve(candidate, sessionCwd)` 再判断「是否等于 dataDir 下受控文件」，从 canonical 值而不是字符串形状做围栏。代价：中，最治本。

## 修好定义
- 值域：`shared//commitments.md`、`shared/./commitments.md`、多 `./`、反斜杠变体都按 `shared/commitments.md` 判为本地路径；`sessionCwd=dataDir` 的 `{ref}` 未键名与 `{path}` 键名都被拒。`tests/core/ifc-unkeyed-path-fences.spec.ts` 的「normalizes repeated separators and dot segments ...」覆盖。
- 表示：`looksLikeLocalPath` 先 `normalizeRelativePathSpelling`（折叠 `[\/]+`、去 `/./`）再跑 cabinet 正则；`..`/凭据段逻辑不变。
- 时序：不适用（同步守卫）。
- 相反证据：BUG-962 只测正写 `shared/commitments.md`；无测试要求 `shared//` 放行。
- 升维：字符串形状归一化只能先归一再判定，不能逐个正则补分隔符。
- L1重构：`looksLikeLocalPath` 统一先做相对路径拼写归一化，所有 cabinet 控制面正则受益。
