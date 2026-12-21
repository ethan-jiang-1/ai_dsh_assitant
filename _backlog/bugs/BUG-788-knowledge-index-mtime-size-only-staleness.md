---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-788：增量索引只认 (absPath, floor(mtimeMs), size)：同长度且保留 mtime 的内容修改永不重索引

> 严重级别：P2（同长度内容被改写、同时 mtime 被保留（rsync -t / 备份恢复 / touch -r / git checkout 回填）时索引永远返回旧文本，新内容搜不到）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

读 `syncFiles` 的 skip 判据，然后等长改写 + `utimesSync` 回原时间，再 search。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-mtime-staleness.ts
```

## 现象与现场证据

```
before change: old hits 1 new hits 0
after same-size mtime-preserving change: old hits 1 new hits 0
snippet: "L1: # Policy\nL2: OLD_VERSION_TOKEN_AAAA\nL3:"
after touching mtime: new hits 1
```

- `index-engine.ts:539-549` 的 skip 判据只有 `prev.absPath === file.absolutePath && prev.mtimeMs === file.mtimeMs && prev.size === file.size`；`:126-131` 把 mtime 存为 `Math.floor(st.mtimeMs)`；`:437-448` 的 kb_docs 只存 mtime/size。
- 相反证据：`v6-slice1-foundations.spec.ts` 只测首次索引与 schema 迁移，无「内容变了但 mtime/size 不变」的用例。

## 根因（读码确认）

- 把 mtime+size 当内容判据；`Math.floor` 又丢亚毫秒精度。知识库允许任意宿主工具写文件，没有契约要求 mtime 必变。

## 复现

1. 建 `knowledge/index.yaml` + `policy.md` 写 `OLD_VERSION_TOKEN_AAAA`，`utimesSync` 固定时间。
2. `search('OLD_VERSION_TOKEN_AAAA')` → 1 hit。
3. 等长覆盖为 `NEW_VERSION_TOKEN_BBBB`，`utimesSync` 回同一时间。
4. 再搜旧 token 仍 1 hit、新 token 0 hits；touch mtime 后新 token 才出现。

## 修复方案（候选，未选定）

- 方案 A：`kb_docs` 加 content_hash；skip 前比对哈希（代价：每次 search 读全文件，可用 ctime/inode 做快速前置）。
- 方案 B：引入显式 rebuild/refresh 并文档化 mtime 假设（代价：默认仍 stale，只能用户自救）。
- 方案 C：用 ctimeMs / birthtimeMs 做额外判据（代价：跨平台语义差异）。
