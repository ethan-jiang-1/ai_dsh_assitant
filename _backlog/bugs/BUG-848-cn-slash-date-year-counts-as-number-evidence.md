---
status: 排查中
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-848：中文/斜杠日期不被数字扫描器跳过：日期里的年份、月、日能当交付数字证据

> 严重级别：P2（日期字段可冒充交付数字证据，把未经正文复算的数字签成 host-recomputed）｜发现：2026-12-22（Round-5 对抗审计）｜状态：排查中

## 抓法

Round-5 表示差分探针：对 `documentPrintsNumber` / `extractDocumentNumbers` 喂中文日期（`2026年12月3日`）、斜杠日期（`2026/12/03`）、`2026年度` 等写法，与既有 ISO 日期不变量（`tests/core/verify-invariants.spec.ts:104`）对拍。

```
node --import tsx/esm runtime/tmp/scratch/round5/verify/probe-number-edges.ts
```

## 现象与现场证据

（`probe-number-edges.ts` 输出摘录）

```
DIFF cn-date 2026: text="截至 2026年12月3日，营收 500 万元。" value=2026 actual=true expected=false
DIFF cn-date 3: text="截至 2026年12月3日，营收 500 万元。" value=3 actual=true expected=false
DIFF cn-date 12: text="截至 2026年12月3日，营收 500 万元。" value=12 actual=true expected=false
DIFF slash-date 2026: text="截至 2026/12/03。" value=2026 actual=true expected=false
DIFF cn-date-only 2026: text="2026年度" value=2026 actual=true expected=false
OK iso-date 2026: … actual=false expected=false
```

- 源码：`packages/dsh-smart-assistant/src/core/verify/verification-trust.ts:55-58` 的日期分支只匹配 `YYYY-MM-DD`（ISO）；`:111-112` 的前导字符守卫只挡 `[\d.,-]`，不挡 `年/月/日` 与 `/`。
- 既有不变量：`tests/core/verify-invariants.spec.ts:104` 断言 `documentPrintsNumber('As of 2026-12-03.', 2026) === false`（日期里的年份不是数字证据）。对照 `docs/contracts/product.md:9`「声明的数字还必须能出现在交付正文里」。

## 根因（读码确认）

`DOCUMENT_NUMBER_SCAN_RE` 的日期跳过分支只认 ISO 日期；`2026年12月3日` / `2026/12/03` 落入第三个（数字）分支，`2026`、`12`、`3` 被作为独立数字推入 `extractDocumentNumbers`。`documentPrintsNumber` 直接 `some` 匹配，于是声明 2026（`script: '2000+26'`）也能「在正文里找到」。

## 复现

1. 在临时 workspace 写 `README.md`：`# 报告\n\n截至 2026年12月3日，营收 500 万元。\n`，`verification.json` 声明 `figures: [{label:'年份', value:2026, script:'2000+26'}]`。
2. 调用 `parseDeliverableVerification(dataDir, deskDir, dirRel, ['README.md','verification.json'], markdown)`（或 `verify_deliverable` 同一 figures）。
3. 期望 `seat-declared`（日期里的 2026 不是数字证据）；实际 `crossCheckDeclaredNumbers` 把「年份」判 verified → trust `host-recomputed`。

## 修复方案（候选，未选定）

- 方案 A：把日期分支扩到中文日期（`\d{4}\s*年\d{1,2}\s*月…`）与 `YYYY/MM/DD`，并加「数字紧跟 `年|月|日|季度|周` 视为日期字段」的后置守卫。代价：日期语法开放，有限枚举仍会漏。
- 方案 B：在 `normalizeForNumberScan` 先做一遍日期掩码（把日期 token 换成等长空格），与 ISO 分支共用一个入口。代价：归一化函数变大，需重跑 200-trial 不变量套件。
- 方案 C：对所有数字 token 做「后随日期单位」判定，命中则丢弃（`5 年` 之类经营数字也拒）。代价：会误伤真实期限类数字，需白名单。
