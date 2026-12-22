---
status: 排查中
severity: P2
opened: 2026-12-22
source: gate
---

# BUG-865：Gate 7 构建新鲜度只比 scratch→lib：`lib/` 里多出的陈旧文件被接受并随包发布（client 只比 index.js）

> 严重级别：P2（源文件改名/删除后遗留的 `lib/*.js` 会通过 Gate 7 并被 `files: ['lib']` 带进发布包）｜发现：2026-12-22（Round-5 门禁元验证）｜状态：排查中

## 抓法

Round-5 门禁元验证：在临时 package 里造「scratch 只产 index.js、lib 里另有 stale.js」的 fixture（fake tsdown），跑 `packageBuildFreshnessProblems`。

```
node --import tsx/esm runtime/tmp/scratch/round5/gates/probe-build-freshness-extra-lib.ts
```

## 现象与现场证据

```
lib/ contains: ["index.js","stale.js"]
packageBuildFreshnessProblems = []
stale.js is shipped by files[] 'lib' but accepted: true
```

- 源码：`checks/gates/build-freshness.ts:99-108` 只遍历 scratch 的 `nodeFiles` 与 lib 比对，从不反向枚举 `lib/`；`:123-130` 浏览器半只比 `client/index.js`。
- 合同：`docs/policy.md:15`「双端 tsdown scratch 字节新鲜度校验（缺失 lib 必红，Node + Browser）」；`build-freshness.ts:57-60` docblock「verify byte-for-byte parity against lib/」。

## 根因（读码确认）

单向比较（scratch ⊆ lib 的每个文件都一致）不保证 lib 没有陈旧多余文件；`lib` 在 `package.json.files` 里，孤儿 chunk 会被发布。

## 复现

1. 正常 build 后删除/改名一个源模块，再跑 tsdown（不走 `pnpm build` 的 `rm -rf lib`），留下孤儿 `lib/stale.js`。
2. 跑 Gate 7：scratch rebuild 只产新文件，每个都一致。
3. `packageBuildFreshnessProblems` 返回 `[]`，孤儿被接受。

## 修复方案（候选，未选定）

- 方案 A：scratch→lib 之后再枚举 `lib/`（排除 `.map`/tsbuildinfo），报不在 scratch 里的多余路径；client 同样比全量文件集。代价：需小 ignore list。
- 方案 B：比两边集合的对称差。代价：同样要 ignore list，还会报 `.d.ts` 孤儿。
- 方案 C：改成 clean temp lib 的 `pnpm build` 全树比对。代价：更慢。
