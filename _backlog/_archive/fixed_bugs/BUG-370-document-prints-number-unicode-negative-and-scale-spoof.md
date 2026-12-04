---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-370：`documentPrintsNumber` 误认 Unicode/会计括号负号与复合量词（`5万3千`/`100千`/`12.5e3`）为正精确值

> 严重级别：P1（正文负数或错位量级可骗过宿主原文回溯并获授 `host-recomputed`）｜发现：2026-12-05（Charter 3 源码审计 + `tsx` 复现探针）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：[`packages/cabinet-core/src/verify/verification-trust.ts`](../../../packages/cabinet-core/src/verify/verification-trust.ts#L76-L98)
- 跑过：`pnpm exec tsx runtime/tmp/scratch/charter-3/repro-extra.ts`
- 看到输出：
  - `text="净利润：−500 万元（Unicode U+2212 负号）"`，`val=500` → `matched=true, trust=host-recomputed`
  - `text="净利润：–500 万元（en-dash U+2013 负号）"`，`val=500` → `matched=true, trust=host-recomputed`
  - `text="本期亏损 (500) 万元（会计括号负数）"`，`val=500` → `matched=true, trust=host-recomputed`
  - `text="实际营收 5万3千元"`，`val=50000` → `matched=true, trust=host-recomputed`
  - `text="总资产 1亿2千万元"`，`val=100000000` → `matched=true, trust=host-recomputed`
  - `text="项目支出 100千元"`，`val=100` → `matched=true, trust=host-recomputed`
  - `text="测算值 12.5e3 元"`，`val=12.5` → `matched=true, trust=host-recomputed`

## 根因（读码确认）
1. `verification-trust.ts:80` 对非负数值仅用 `(?<![\d.,-])` 拒绝 ASCII 连字符 `-`，放行了 Unicode 减号 `−`（`U+2212`）、短破折号 `–`（`U+2013`）及财务报表常见的括号负数 `(500)`。
2. 第 87–90 行对 `万` 后缀仅排除 `(?![亿兆])`、对 `亿` 后缀仅排除 `(?![兆])`，导致 `5万3千`（53,000）命中 `50000`、`1亿2千万`（120,000,000）命中 `100000000`。
3. 第 91–93 行普通数字分支未排除 `千`、`百`、`K`/`M`/`B` 缩写及科学计数法 `e3`，导致 `100千元` 命中 `100`、`12.5e3` 命中 `12.5`。

## 复现
1. 在交付正文写 `净利润：−500 万元`、`本期亏损 (500) 万元`、`实际营收 5万3千元` 或 `项目支出 100千元`。
2. 调用 `documentPrintsNumber` 或 `assessSeatVerification` 核验正数 `500` / `50000` / `100`。
3. 观察全部返回 `matched=true` 且获授 `trust: "host-recomputed"`。

## 修复方案（候选，未选定）
- 方案 A：在 `documentPrintsNumber` 收紧 `prefix`（拒绝 ASCII `-`、`−`、`–` 及紧邻数字的括号负数 `\(\s*<num>\s*\)`）并收紧 `suffix`（`万` 禁接 `[\d亿兆千百十]`，`亿` 禁接 `[\d兆万千百十]`，纯数字禁接 `[万亿兆千百]|[KMB](?![A-Za-z])|[eE][+-]?\d`）。（代价：无侵入、立即拦截符号反转与量级错配；需确保 `(1)` 等条款序号不与独立正文金额混淆。）
- 方案 B：匹配前先做文档字符规范化（将 `−`/`–` 归一化为 `-`），并对括号负数做专段识别屏蔽后再跑词边界与中文/SI 量级后缀约束。（代价：同时让用 Unicode 减号书写负数的合法报告可正确核验负数。）

## 修好定义

- documentPrintsNumber 规范化 Unicode 负号与会计括号负号，并屏蔽复合汉字、科学计数及英制缩写量词伪装。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 1）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
