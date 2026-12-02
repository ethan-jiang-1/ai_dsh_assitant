---
status: 排查中
severity: P2
opened: 2026-12-02
---

# BUG-166：`checkCitations` 静默放行指向目录的引用，且 `citationsFromRecord` 仅认英文 `## Evidence` 致中文交付引用门空转

> 严重级别：P2（引用核验门禁假阳性空转与漏检目录伪引用）｜发现：2026-12-02（RE-03 探索式测试 E3 实跑探针确认）｜状态：排查中

BUG-117 已将决策备忘门升级为中文优先双语标题，但引用核验门 `citations.ts` 仍只认英文 `## Evidence`（不含编号与冒号），导致中文交付物中的 `## 依据` / `## 证据` 章节在 `verify_deliverable` 下 100% 跳过引用校验并报告 `citations=0 verified, 0 issues`；同时 `checkCitations` 忽略了 `SafeBoundaryFs` 对目录返回的 `unreadable` 结果，直接放行指向目录的伪引用。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-02-memo-links-citations-freshness.ts`（第 5 节）实测输出：

1. `checkCitations(bundleDir, [{ target: 'subdir', claim: 'citing a directory' }, ...])` 对存在的目录 `'subdir'` **未报任何错误**（`problems` 中不含 `subdir`）。
2. `citationsFromRecord('## 依据\n- `01-overview.md` — 概览\n')` 返回 **`[]`**（英文 `## Evidence` 返回 `[{ target: '01-overview.md', claim: 'overview' }]`）。

## 根因（读码确认）

1. [citations.ts:121-136](../../packages/cabinet-core/src/verify/citations.ts#L121-L136)：`fs.readText(branded.value)` 遇到目录时返回 `{ kind: 'unreadable', reason: 'subdir is not a regular file' }`（[fs.ts:63](../../packages/cabinet-core/src/safety/fs.ts#L63)），但 `checkCitations` 仅判断 `absent` 与 `escaped`，漏掉 `unreadable` / `corrupt` 导致静默放行。
2. [citations.ts:144](../../packages/cabinet-core/src/verify/citations.ts#L144)：`lines.findIndex(line => /^#{1,3}\s+Evidence\s*$/iu.test(line))` 仅匹配英文 `Evidence`。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e3-verify-brain/probe-02-memo-links-citations-freshness.ts`。
2. 观察第 5 节：`subdir` 目录引用未出现在 `problems` 中，`citationsFromRecord ZH` 返回 `[]`。

## 修复方案（候选，未选定）

- **方案 A（推荐）**：在 `citations.ts:121-130` 中对 `read.kind !== 'ok'`（含 `unreadable`/`corrupt`）一律记入 problem；在 `citationsFromRecord` 中补齐中文双语标题别名（`Evidence` / `依据` / `证据` / `参考来源` / `引用来源`，兼容编号与冒号），与 `memo-gate.ts` 口径一致。代价：需视需要新增 `unreadable-local-file` 或复用 `missing-local-file` reason。
- **方案 B**：仅修复 `read.kind !== 'ok'` 目录放行，暂不扩大中文标题匹配范围。缺点：中文交付物引用门仍继续空转。
