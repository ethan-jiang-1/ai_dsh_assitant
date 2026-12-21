---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-788：增量索引只认 (absPath, floor(mtimeMs), size)：同长度且保留 mtime 的内容修改永不重索引

> 严重级别：P2（同长度内容被改写、同时 mtime 被保留（rsync -t / 备份恢复 / touch -r / git checkout 回填）时索引永远返回旧文本，新内容搜不到）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r3-knowledge-core.spec.ts + tests/host/round4-r3-knowledge-ingest.spec.ts 32/32 绿（修前 26 红） ｜ 去向：none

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

## 修好定义

- **值域**：`kb_docs` 增 `content_hash`（Schema v4）；同长度 + 还原 mtime 的改写被识别，旧 token 0 命中、新 token 命中。`it('BUG-788 value: same-size content change with restored mtime is reindexed (content hash, not mtime)')`。
- **表示**：仅 mtime 变、字节相同的文件不重复 chunk（命中唯一且不重复）。`it('BUG-788 representation: an mtime-only touch with identical bytes does not drop or duplicate hits')`。
- **时序**：已建索引在文件被外部改写后下一次 search 自愈；rebuild 后结果相同。`it('BUG-788 timing: a stale index self-heals on the next search and a rebuild keeps the same result')`。
- **相反证据**：`tests/core/v6-slice1-foundations.spec.ts`「BUG-443…」与「BUG-702…」继续绿（schema 迁移自动重建、不碰外来库）。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts`：`kb_docs` 增 `content_hash`，`CABINET_KB_SQLITE_SCHEMA_VERSION` 3 → 4（旧库自动 drop 重建）；`syncFiles` 每次按内容 SHA-256 比对（absPath + content_hash），不再以 mtime/size 作为内容不变的依据。`docs/contracts/security.md` 的 Schema 版本同步为 v4。
- **回归**：`tests/core/round4-r3-knowledge-core.spec.ts`：`BUG-788 value/representation/timing`（3 条）。修前红（同长度+还原 mtime 改写后 old 1 hit / new 0 hit）→ 修后绿（old 0 / new 1，rebuild 后仍一致）。相邻：`v6-slice1-foundations` 5/5、core 78/78。
- **残余风险**：每次 search 对每个候选文件读一遍做 SHA-256（原先 stat-only）；集合很大时 I/O 增加，但换来内容级正确性。旧 schema 的派生索引自动重建（可丢弃缓存）。
