---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-779：记忆 Hub 的搜索只过滤两份主记忆文件，席位专属记忆（与最近变化）不参与筛选

> 严重级别：P2（搜索框 aria-label 是「筛选记忆、打法与资料」；输入查询后主文件被过滤，但「幕僚各自记得的」仍原样显示不匹配条目，用户会误以为该席位记忆匹配了）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

合同定向 + happy-dom：渲染记忆 Hub，选 vault 席，输入查询「账单」，看主卡过滤而席位块是否仍显示无关条目。

```
pnpm exec vitest run --config runtime/tmp/scratch/round4/client/vitest.scratch.config.ts runtime/tmp/scratch/round4/client/memsearch.spec.tsx
```

## 现象与现场证据

```
SEAT_MEM_AFTER_SEARCH "幕僚各自记得的选择一位幕僚…ChiefSealed Vault内密严格隔离（Sealed Vault）…Isolated private memo"
SEARCH_VALUE 账单
```

- `memory-remembered-view.tsx:285` 的主文件条目走了 `allEntries.filter(it => matchText(...))`。
- `:379-380` 的席位条目是 `const seatEntries = parseMemoryEntries(seatMem.text)` 全量分组，`q` 没用上；`:600` 的 `recentChanges` 也是全量。
- `memory-hub-panel.tsx:730` 的搜索 aria-label 写的是「筛选记忆、打法与资料」。
- 现有 `tests/client/memory-hub-redesign.spec.ts` 没有 search 断言。

## 根因（读码确认）

- 搜索过滤只在 `renderMemoryCard` 内做；席位记忆/最近变化两节没接 `matchText`，同一查询下作用域不一致。

## 复现

1. 用 `memsearch.spec.tsx` 的 mock（USER.md 两条、shared 占位、seat vault 记忆 `- Isolated private memo`）。
2. 渲染 Hub → 选 vault → 等席位记忆出现。
3. 在 `dsha-memhub-search` 输入「账单」→ 主卡被过滤，席位块仍含 `Isolated private memo`。

## 修复方案（候选，未选定）

- 方案 A：`seatEntries` 也 `filter(it => matchText(...))`，空时给「无匹配」提示（代价：小）；`recentChanges` 同理。
- 方案 B：把搜索框作用域缩到主文件，改 aria-label/placeholder 文案（代价：改文案与预期）。
- 方案 C：把三节筛选收口到同一 helper 并显示匹配计数（代价：中）。
