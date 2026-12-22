---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-857：单字中文查询永远 0 命中：查询侧发单字 token，FTS 索引只有 CJK 2-gram

> 严重级别：P2（`kb_search` 查单个汉字（如「税」）永远 0 命中，尽管文档含「增值税」；两种后端同病）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s3-knowledge-residual.spec.ts + tests/host/round5-s3-pending-supersede.spec.ts 17/17 绿（修前 11 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 分词对拍：对同一索引分别查 `税`、`增值税`、`税制`，看 `tokenizeLexical` 的 token 与 `toFtsTokens` 的索引 token 是否同域。

```
node --import tsx/esm runtime/tmp/scratch/round5/knowledge/probe-cjk-single-char-query.ts
```

## 现象与现场证据

```
tokenizeLexical(税): [ '税' ]
indexed CJK stream for 增值税 (first 8): [ '增值', '值税' ]
{"query":"税","backend":"sqlite-fts5","indexedFiles":1,"hitCount":0}
{"query":"增值税","backend":"sqlite-fts5","indexedFiles":1,"hitCount":1}
{"query":"税制","backend":"sqlite-fts5","indexedFiles":1,"hitCount":1}
```

- 源码：查询侧 `core/brain/recall.ts:63-67` 对 1-char CJK run 产单字 token；索引侧 `core/knowledge/index-engine.ts:301-304` 的 `toFtsTokens` 与纯 JS fallback 用 `tokenizeLexicalStream`（`recall.ts:42-57`），CJK run 只产重叠 2-gram，从不产单字。
- 合同：`host/verify-tool.ts:873` 的 kb_search query 描述「Search terms (Chinese or English, treated strictly as data)」；`recall.ts:63` 注释承诺「plus single-char fallback for 1-char runs」。

## 根因（读码确认）

查询与索引两侧的 CJK token 集合不同域：查询 `税` 去找 token `税`，索引只存 `增值`/`值税`。两种后端都 0 命中。

## 复现

1. 集合文档 `tax.md` 写「增值税改革要点。」并配 `index.yaml`。
2. `search({query:'税', collections})` → `hitCount: 0`（backend sqlite-fts5，indexedFiles 1）。
3. `search({query:'增值税'})` → 1；`search({query:'税制'})` → 1。

## 修复方案（候选，未选定）

- 方案 A：索引 stream 也发 CJK 单字（fallback set 同步），并 bump schema 版本触发重索引。代价：FTS 索引变大，BM25 长度归一变化。
- 方案 B：搜索时若 query 全是单字 CJK，则走 chunk 文本 `LIKE '%税%'` 的子串扫描。代价：单独代码路径 + 扫描成本。
- 方案 C：把 1 字查询扩展成包含它的所有 2-gram。代价：不可行（组合爆炸），仅作否决记录。

## 修好定义

- 值域：单字 CJK 查询（`税`）命中；多字 CJK（`增值税`）与英文查询不受影响。`it('BUG-857 值域: 单字 CJK 查询命中')`
- 表示：`tokenizeLexical` 查询侧不变（单字仍单字、多字仍 2-gram），索引侧补 CJK 单字 stream；两后端同结果。`it('BUG-857 表示: 多字 CJK 与英文查询不受影响')`
- 时序：`rebuild()` 后单字查询仍命中（schema version 4→5 自动重建旧库）。`it('BUG-857 时序: 重建索引后单字查询仍命中')`
- 相反证据：`docs/contracts/data-model.md:17` kb_search 合同；`host/verify-tool.ts:873` 的 query 描述；旧 recall 测试保持绿。
