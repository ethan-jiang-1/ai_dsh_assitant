---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-794：查询 >24 词时 `tokenizeLexical` 先列完拉丁词再列 CJK 2-gram：`slice(0,24)` 把中文词全丢掉

> 严重级别：P2（26 词查询（24 拉丁 + 2 中文）先输出全部拉丁词再输出 CJK 2-gram，`slice(0,24)` 把「毛利」「利率」丢掉 → 中文词不参与检索）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

值域轴：构造 26 词的混合查询，直调 tokenizeLexical / buildFtsMatchQuery。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-query-term-cap.ts
```

## 现象与现场证据

```
26 terms, first 24 全是 word0..word23
dropped by slice: ["毛利","利率"]
```

- `index-engine.ts:314-318` 的 tokenizeLexical 先输出全部拉丁词、再输出 CJK 2-gram；`recall.ts:42-68` 的 `slice(0,24)` 按顺序截断。
- 结果：有 24+ 个拉丁词时，中文词永远进不了 FTS 查询。
- 相反证据：既有测试只覆盖短查询。

## 根因（读码确认）

- 词元上限按「出现顺序」而不是按语言/权重公平分配；拉丁词恒占满配额。

## 复现

1. 查询 = 24 个拉丁词 + 「毛利 利率」。
2. `buildFtsMatchQuery` 取前 24 词 → 中文 2-gram 被丢。
3. 搜含「毛利」的文档 → 0 hit。

## 修复方案（候选，未选定）

- 方案 A：按语言交错取词，或给 CJK 词保留配额（代价：小）。
- 方案 B：上限前先做去重/停用词过滤，按 token 长度/稀有度排序（代价：需定义权重）。
- 方案 C：不截断（代价：FTS 查询变长）。
