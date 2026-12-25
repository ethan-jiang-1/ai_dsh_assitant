---
status: 已修
severity: P1
opened: 2026-12-25
source: contract
classes: [M3, M4]
---

# BUG-1038：`migrateDeskContents` 只查源树软链、不查目标目录既有软链——搬家可把机密交付物写到工作台外

> 严重级别：P1（函数注释明言 "without following symlinks"，但目标目录既有软链被 `mkdirSync/copyFileSync` 跟随；`validateDeskDir` 只校验根路径、不查子项，搬家把旧工作台机密交付物写到工作台外）｜发现：2026-12-25（Round-8 对抗审计 · r8-ifc-security）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
构造 `oldDesk/deliverables/secret.md`、`newDesk/deliverables -> outside` 的软链，调用导出的 `migrateDeskContents(oldDesk, newDesk)`，检查 `outside/secret.md`。

## 现象与现场证据
`final-probes.ts` 输出：

```
=== F5 migrateDeskContents follows a destination symlink ===
{"result":{"migratedFiles":1,"skippedConflicts":0},"outsideFileExists":true,"outsideContent":"CONFIDENTIAL DELIVERABLE"}
```

另实跑 `probe-validate-desk-symlink.ts`：含 `deliverables -> outside` 软链子项的 `newDesk` 仍被 `validateDeskDir` 接受（`{"ok":true,"canonicalPath":".../new-desk","warnings":[]}`），所以生产入口不会先拦住这个目标目录。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/host/host-fs-gateway.ts:858-875` 的 `walk` 只对 `src` 做 `lstatSync` 并跳过源侧 symlink；对 `dst` 没有任何 `lstat`/canonical containment 检查。`mkdirSync(dst, { recursive: true })` 对已存在的目录软链直接成功，`copyFileSync(src, dst)` 跟随软链写到外部；`existsSync(dst)` 也跟随。`runRelocateDeskDir` 先 `ensureWorkspaceDirectory(canonicalPath)` 再调用本函数，不清理/拒绝子项软链。

## 复现
1. `mkdir oldDesk/deliverables`、`writeFile oldDesk/deliverables/secret.md`。
2. `symlink(outside, newDesk/deliverables)`。
3. `migrateDeskContents(oldDesk, newDesk)` → `{ migratedFiles: 1, skippedConflicts: 0 }`，`outside/secret.md` 内容 `CONFIDENTIAL DELIVERABLE`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`walk` 每层对 `dst` 做 `lstatSync(dst,{throwIfNoEntry:false})`，若为 symlink 或非目录/非普通文件即跳过并计 `skippedConflicts`；或先 `resolveCanonicalSync(dst)` 并验证 `isInsideDir(targetRoot)`。
- 方案 B：搬家前对 `newDeskDir` 整棵树做 `lstat` 扫描，发现任意 symlink 即拒绝搬家（fail-closed）。代价：多一次 O(N) 扫描，会拒绝用户有意放置的软链。
- 方案 C：目标写入统一走 `SafeBoundaryFs.writeText`（已有逐段软链检查）。代价：`migrateDeskContents` 要改为 async 或引入同步边界封装。

## 修好定义
- 值域：目标 `newDesk/deliverables` 为既有软链 → outside 下不出现 secret/victim，`migratedFiles===1`、`skippedConflicts>=2`，干净文件仍迁入；`validateDeskDir` 子项软链不再导致写穿。`tests/host/host-fs-gateway.spec.ts` 的「never follows a pre-existing destination symlink ...」覆盖。
- 表示：每次写前对 `dst` 做 `lstatSync(dst,{throwIfNoEntry:false})`；目录源遇软链/非目录跳过，文件源遇存在/悬空软链计冲突。
- 时序：不适用（同步搬家）。
- 相反证据：旧实现只用 `existsSync`（跟随软链）并 `mkdirSync/copyFileSync`；函数注释本就承诺 without following symlinks。
- 升维：`mkdirSync/copyFileSync` 会跟随目标软链，必须逐层 lstat 目标。
- L1重构：`migrateDeskContents` 的 walk 统一对 dst 做 lstat 检查，源侧软链跳过语义保留。
