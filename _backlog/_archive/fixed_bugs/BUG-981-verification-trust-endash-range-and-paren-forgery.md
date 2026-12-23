---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-981：`extractDocumentNumbers` 把 en-dash 价格区间与非财务括号（`编号(100)`/`例(50)`）伪造成负数，签发假 `host-recomputed`

> 严重级别：P1（核验可信度防伪失守：文档无负数时，声称 `-200` / `-100` 可获绿色「已机械复核」背书）｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Verify/Trust）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（bcc67cdc）检出 7 项问题并已全部原地修绿（135/135 + tsc）｜去向：none

## 抓法
数字解析对抗模糊测试 + `pnpm exec tsx -e` 探针 `PROBE 1` & `PROBE Q`。

## 现象与现场证据
- `"预算 ¥ 100 – ¥ 200"` → `[100, -200]`；`assessSeatVerification` 对 `{ label: 'deficit', value: -200 }` 返回 `trust: 'host-recomputed'`（反而拒绝正数 `200`）。
- `"预算 100–200 元"` → `[100]`（上界 `200` 静默丢失）。
- `"详见编号(100)及例(50)说明"` → `[-100, -50]`；对 `{ label: 'neg', value: -100 }` 返回 `trust: 'host-recomputed'`。
- 另见 `"见(10)"` → `[-10]`、`"100--500"` → `[100, -500]`、`"100万3"` → `[3]`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/verify/verification-trust.ts:76-107`：`normalizeForNumberScan` 无条件把 `\u2013` 替换成 ASCII `-`，且把任何不在窄白名单 `NON_FINANCE_PAREN_PREFIX_RE` 后的括号数字改成 ` -${inner}`。

## 复现
1. 传入文档 `"预计采购成本区间 ¥ 100 – ¥ 200"` 与声明项 `{ label: 'deficit', value: -200, kind: 'figure' }` 给 `assessSeatVerification()`。
2. 观察返回 `verified: ['deficit'], trust: 'host-recomputed'`。
3. 传入 `"详见编号(100)"` 与 `{ label: 'neg', value: -100 }` 同样获 `host-recomputed`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：不在 `<num> [–—-] <currency>? <num>` 区间内把连接符转为负号（提取两个正数）；扩展非财务前缀或仅在带货币符号/会计表列语境下把括号视作负数。（代价：极少数散文裸 `(500)` 会保守降级为 `seat-declared`。）
- 方案 B：负号提取严格要求显式 `-`/`−` 或括号内带币种符号（如 `($500)`/`(¥500)`）。（代价：最简洁防伪，零假阳性。）
## 修好定义
- 值域：`¥ 100 – ¥ 200`、`100万 - 200万`、`100万–200万`、`100亿 - 200亿` 保留双正界；`编号(100)`/`例(50)`/`见(10)`/`成本 100 元(2)`/`利润 100（2025）`/`总计 500 万 (100)` 不伪造负数；`100万3`/`100万 3` 不漏出 `3`（`tests/core/verify-invariants.spec.ts` BUG-981）。
- 表示：仍保留 `亏损 (500)`、`亏损 (500e3)`、`(-500)万元`、`($500)` 正例。
- 时序：不适用（纯解析函数）。
- 相反证据：既有 `verify-invariants.spec.ts` 属性测试全绿，对齐 `security.md` §1.6。
