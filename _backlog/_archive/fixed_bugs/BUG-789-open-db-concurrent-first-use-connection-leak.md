---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-789：`openDb()` 并发首查无重入保护：重复打开多个 SQLite 连接，`close()` 只关最后一个（句柄泄漏）

> 严重级别：P2（`kb_search` 声明 `isConcurrencySafe: () => true`；3 个并发首查开 3 个连接，`close()` 后仍剩 2 组 db/wal/shm fd；后续 rebuild 删文件/Windows 会失败，也可能 SQLITE_BUSY）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r3-knowledge-core.spec.ts + tests/host/round4-r3-knowledge-ingest.spec.ts 32/32 绿（修前 26 红） ｜ 去向：none

## 抓法

读 `openDb()` 的 await 窗口，用 3 个并发 `search()` 首查后 `lsof` 数 fd。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-concurrent-open.ts
```

## 现象与现场证据

```
results: 1 1 1
open db handle count: 8
after close, lsof kb-index lines: 7
... 20u kb-index.db / 21u -wal / 22u -shm / 23u kb-index.db / 24u -wal / 25u kb-index.db
```

- `index-engine.ts:391-401` 的 `if (this.db !== undefined) return this.db` 在 `await import('node:sqlite')` 之前；`:477-499` 的 `this.db = tryInit()` 无 in-flight promise 复用；`:752-762` 的 `close()` 只关 `this.db`。
- `host/verify-tool.ts:889` 的 `isConcurrencySafe: () => true`。
- 相反证据：`tests/core/knowledge-and-ifc.spec.ts` 的并发场景只有交替的串行 await；无「只开一个连接」的断言。

## 根因（读码确认）

- async 单例惰性初始化：两个调用都在 await 前看到 `this.db === undefined`，各自 `tryInit()` 并覆盖 `this.db`；第一个连接失去引用但不 close。

## 复现

1. `const idx = new CabinetKnowledgeIndex(dbPath)`（首次，db 不存在）。
2. `await Promise.all([idx.search(q), idx.search(q), idx.search(q)])`。
3. `lsof -p <pid> | grep kb-index.db` → 3 组 db/wal/shm fd；`idx.close()` 后仍剩 2 组。

## 修复方案（候选，未选定）

- 方案 A：把 init 变成 memoized promise（`private opening?: Promise<...>`），close 时清空（代价：处理 open 失败/close 后重开）。
- 方案 B：await import 之后再 re-check `this.db` 并只让第一个 tryInit 执行（代价：要小心不泄漏新建连接）。
- 方案 C：`node:sqlite` 改同步 lazy require，消除 await 窗口（代价：打破零启动成本设计）。

## 修好定义

- **值域**：并发首查共享同一个 in-flight open promise，只建 1 个 `DatabaseSync` 连接；`close()` 后该文件的 fd 归零。`it('BUG-789 value: three concurrent first searches open exactly one SQLite connection and close() releases it')`。
- **表示**：3 个并发 search 均返回相同 backend/hits（共享连接不改变结果）。同一条测试。
- **时序**：`close()` 落在 open 进行中时，完成后不会把连接挂回 `this.db`（按 generation 丢弃并关闭）；close 后下一次 search 可干净重开。`it('BUG-789 timing: close() during an in-flight open does not leak and a later search reopens cleanly')`。
- **相反证据**：`tests/core/knowledge-and-ifc.spec.ts` 与 `tests/core/v6-slice1-foundations.spec.ts` 的串行检索/迁移用例继续绿。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts`：`CabinetKnowledgeIndex` 增单飞 `opening` promise 与 `generation`；`openDb` 复用 in-flight open，`close()` 递增 generation 并清空 opening，in-flight init 完成后发现 generation 变化即 close 丢弃，不再写回 `this.db`。
- **回归**：`tests/core/round4-r3-knowledge-core.spec.ts`：`BUG-789 value/timing`（2 条，经 `/dev/fd` 的 fstat inode 计数）。修前红（3 并发首查 fd=3，close 后 fd=2）→ 修后绿（fd=1，close 后 0；close-during-open 后 fd=0 且可重开）。相邻：`knowledge-and-ifc` 5/5、`v6-slice1-foundations` 5/5、core 78/78。
- **残余风险**：fd 计数断言只在有 `/dev/fd` 的平台执行（Windows 上跳过该断言，仅断言 hits）；搜索 catch 分支仍会 close 共享连接（既有并发失败路径，未在本卡扩大）。
