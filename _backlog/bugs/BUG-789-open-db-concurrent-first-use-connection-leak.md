---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-789：`openDb()` 并发首查无重入保护：重复打开多个 SQLite 连接，`close()` 只关最后一个（句柄泄漏）

> 严重级别：P2（`kb_search` 声明 `isConcurrencySafe: () => true`；3 个并发首查开 3 个连接，`close()` 后仍剩 2 组 db/wal/shm fd；后续 rebuild 删文件/Windows 会失败，也可能 SQLITE_BUSY）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
