---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-793：幂等 dedupe 的异源同字节入库会改写 `fileSources` 归属：原来源下一版变成限定名重复文件

> 严重级别：P2（内容相同的异源入库走 dedupe 分支仍写 `fileSources`，把原来源的归属改成新来源；原来源下一版入库落到 `README-alpha-readme.md`，旧版未归档、base 仍是旧内容）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

时序轴：先 alpha 入库、再 beta 同字节入库、再 alpha v2；观察 `fileSources` 与落点。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-dedupe-slug-steal2.ts
```

## 现象与现场证据

```
fileSources 从 alpha-readme 变 beta-readme
alpha v2 落到 README-alpha-readme.md
superseded: undefined
base 仍是旧内容
```

- `host-fs-gateway.ts:566-569` 的 dedupe 分支仍执行 `doc.fileSources[finalRel] = sourceSlug`。
- 后果：归属被改成 beta；alpha 的下一版被当成「另一个来源」的限定名文件，没有 supersede。
- 相反证据：`knowledge-ingest-seams.spec.ts` 的 dedupe 用例只测同源重复，没测异源同字节。

## 根因（读码确认）

- 幂等 dedupe 只比内容，不看来源归属；命中后仍无条件覆盖 fileSources。

## 复现

1. alpha 的 `README.md` 入库（slug `alpha-readme`）。
2. beta 的 `README.md`（同字节）入库 → dedupe，`fileSources` 被改成 beta-readme。
3. alpha v2（改内容）入库 → 落到 `README-alpha-readme.md`，base 仍是旧内容。

## 修复方案（候选，未选定）

- 方案 A：dedupe 命中时不要覆盖既有 `fileSources` 归属（代价：小）。
- 方案 B：`fileSources` 改多值/来源集合（代价：结构迁移）。
- 方案 C：异源同字节也保留独立文件名（不走 dedupe）（代价：重复文件）。
