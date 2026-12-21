---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-794：查询 >24 词时 `tokenizeLexical` 先列完拉丁词再列 CJK 2-gram：`slice(0,24)` 把中文词全丢掉

> 严重级别：P2（26 词查询（24 拉丁 + 2 中文）先输出全部拉丁词再输出 CJK 2-gram，`slice(0,24)` 把「毛利」「利率」丢掉 → 中文词不参与检索）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r3-knowledge-core.spec.ts + tests/host/round4-r3-knowledge-ingest.spec.ts 32/32 绿（修前 26 红） ｜ 去向：none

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

## 修好定义

- **值域**：`buildFtsMatchQuery` 的 24 词预算按语言交错选取（拉丁/CJK 各占份额），24 拉丁词 + 「毛利 利率」仍含 CJK 2-gram，中文文档可命中。`it('BUG-794 value: a 24-latin-word query still includes CJK terms and finds the Chinese document')`。
- **表示**：更长的拉丁词列表（如 100 词 + CJK）与把 CJK 放前的同义查询同样保留 CJK 配额。`it('BUG-794 representation: CJK term quota holds for longer Latin lists and for reordered mixed queries')`。
- **时序**：纯拉丁 24+ 词查询仍命中拉丁文档（未因配额改动丢拉丁词）。`it('BUG-794 timing: a pure-Latin 24+ term query still hits its Latin document (no quota regression)')`。
- **相反证据**：`tests/core/v6-slice1-foundations.spec.ts`「BUG-443…」、`tests/core/round2-r4-recall-lexical.spec.ts`「BUG-733…」继续绿。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts`：`buildFtsMatchQuery` 改走 `selectFtsQueryTerms`：超过 24 词时把拉丁词与 CJK 词分开后交替取（各占预算、不饿死 CJK），24 词以内原样返回。`tokenizeLexical` 的拉丁先/CJK 后顺序不变（其他消费者仍按原序取全量）。
- **回归**：`tests/core/round4-r3-knowledge-core.spec.ts`：`BUG-794 value/representation/timing`（3 条）。修前红（24 拉丁词 + 毛利率 的查询 0 hit）→ 修后绿（中文文档命中；100 词与 CJK 前置查询同样命中；纯拉丁 24 词仍命中）。相邻：`v6-slice1-foundations` 5/5、`round2-r4-recall-lexical` 2/2、core 78/78。
- **残余风险**：probe 自己 `tokenizeLexical(q).slice(0,24)` 仍会打印丢弃 CJK（那是旧探针的诊断切片，不是生产路径）；FTS 查询构造已按语言公平选词。24 词硬预算保留（只换分配方式）。
