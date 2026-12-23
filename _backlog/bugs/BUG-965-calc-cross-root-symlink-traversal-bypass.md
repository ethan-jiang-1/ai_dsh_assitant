---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-965：`runOfflineCalc` 跟随从一个允许根指向另一允许根的软链，绕过自身软链拒读防线

> 严重级别：P1（`cabinet_calc` 离线沙箱在多允许根下违背 BUG-284/BUG-694 软链硬拒不变量）｜发现：2026-12-23（Round-7 对抗审计 · Squad 1 · IFC/Calc）｜状态：排查中

## 抓法
`pnpm exec tsx -e` 构造 `deskDir/cross-root-link.txt -> authDir/secret.txt` 并调用 `runOfflineCalc`。

## 现象与现场证据
- `allowedReadRoots=[authDir, deskDir]`：`{ ok: true, result: '42\n', filesRead: ['.../auth/secret.txt'] }`。
- 对照组 `allowedReadRoots=[deskDir]`：`{ ok: false, error: 'calculation target must be a regular non-symlink file: cross-root-link.txt', filesRead: [] }`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/ifc/calc.ts:544-557` 先调用 `resolveCanonicalSync(relPath, cwd)` 跟随软链得到 `authDir/secret.txt`，选定 `walkRoot = authDir` 后再调 `findSymlinkBelowRoot(authDir, 'cross-root-link.txt', deskDir)`；由于 `authDir` 下并无软链，返回 `undefined`，且因 `walkRoot !== undefined` 跳过了 `else if (lstatSync(rawTarget)?.isSymbolicLink())`。

## 复现
1. 建立两个允许根 `deskDir` 与 `authDir`，在 `deskDir/cross-root-link.txt` 建软链指向 `authDir/secret.txt`（内容 `42\n`）。
2. 调用 `runOfflineCalc('return readText("cross-root-link.txt")', [authDir, deskDir], deskDir, ...)`。
3. 观察返回 `{ ok: true, result: '42\n' }`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `resolveCanonicalSync` 之前无条件检查 `lstatSync(rawTarget)?.isSymbolicLink()` 并对所有匹配的词法根（含 `cwd`）执行 `findSymlinkBelowRoot`。（代价：极小改动，完全符合 BUG-284/BUG-694 意图。）
- 方案 B：从最深匹配词法祖先根逐段 `lstatSync` 检查 `rawTarget` 路径上的每个分量。（代价：同时拦住中间目录软链跨根。）
