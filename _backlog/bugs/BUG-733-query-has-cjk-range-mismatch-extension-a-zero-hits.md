---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-733：queryHasCjk 的字符域与 tokenizeLexical 的 CJK_RUN_RE 不一致 → CJK 扩展 A / 兼容区单字查询必零命中

> 严重级别：P1（合法 CJK 查询（扩展 A `㐀` / 兼容区 `豈`）`queryHasCjk=true` 却 `tokenizeLexical=[]`，`scoreLexicalText` 恒 0 → CJK fallback 永远搜不到；两个 CJK 字符类常量各写一份）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：排查中

## 抓法

合同定向探索（表示轴：Unicode 范围）：对照 `recall.ts` 的 `CJK_QUERY_RE`（`\u3400-\u9fff\uf900-\ufaff`）与 `CJK_RUN_RE`（`\u4e00-\u9fff`），用扩展 A / 兼容区字符实跑 tokenize/score。

## 现象与现场证据

- 读码 `src/core/brain/recall.ts:29`（`CJK_QUERY_RE = /[\u3400-\u9fff\uf900-\ufaff]/u`）vs `:39-55` 的 `CJK_RUN_RE = /[\u4e00-\u9fff]+/gu`；`queryHasCjk` 与 `tokenizeLexical` 各用一份。
- 实跑 `runtime/tmp/scratch/round2/session-recall/repro-core.ts`：
  ```
  query "㐀" queryHasCjk= true tokenizeLexical= []
  compat ideograph "豈" queryHasCjk= true tokens= [] score= 0
  ```
  → `scoreLexicalText('x㐀y', '㐀') = 0`（文本里真有该字符）。
- 同理 `ヒンディー` / `한국어`：queryHasCjk=false、tokenize=[] → 非汉字 CJK 查询也不走 fallback（假名/韩文）。

## 根因（读码确认）

- 两个字符类范围不一致（`\u3400-\u9fff` 比 `\u4e00-\u9fff` 多出扩展 A，且 queryHasCjk 还含兼容区）。
- tokenizeLexical 只认 `\u4e00-\u9fff`，且 `scoreLexicalText` 的 phrase 路径因 phrases 也依赖 `extractQueryPhrases` 的 ≥2 字规则：单字查询 phrase 为空 → 恒 0。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/session-recall/repro-core.ts`（第 2 段）
2. 或：`queryHasCjk('㐀') === true`、`tokenizeLexical('㐀') === []`、`scoreLexicalText('x㐀y','㐀') === 0`。

## 修复方案（候选，未选定）

- 方案 A：共享一个 CJK 字符类常量（queryHasCjk 改由 tokenize 结果推导），并考虑 Ext B 的码点范围（代价：要补范围测试）。
- 方案 B：`queryHasCjk` 改为「tokenizeLexical(query).length > 0 或含非 ASCII」的判断（代价：假名/韩文行为变化）。
- 方案 C：单字查询放宽 phrase 的 ≥2 字门槛（代价：噪音上升）。
