---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-367：`parseDeliverableVerification` 允许席位自写 `checks[]` 与同名标签劫持 `host-recomputed` 绿标

> 严重级别：P1（核验防伪与 UI 绿标信任边界被伪造突破）｜发现：2026-12-05（Charter 3 源码审计 + `tsx` 复现探针）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L917-L1002)
  - [`packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts`](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts#L43-L49)
- 跑过：`pnpm exec tsx runtime/tmp/scratch/charter-3/repro-verification-trust.ts`
- 看到输出：
  - `GET /api/cabinet.deliverable` 返回 `"header": "100% 宿主机械复核通过"`、`"trust": "host-recomputed"`，且 `rows[0]`（来自席位自写 `checks[]`、`value: "虚假净利润 ¥9,999 万 (未核验自报)"`）被错误标上 `"ok": true`；
  - `GET /api/cabinet.state` 返回 `"verified": true`、`"verificationTrust": "host-recomputed"`。

## 根因（读码确认）
1. `parseDeliverableVerification`（`cabinet-routes.ts:917-933`）将未经核验的 `rec.checks` 直接推入 `rows`，并用席位自写 `rec.summary`（或 `rec.checks` 的 `passCount`）生成 `derivedHeader`；而 `assessSeatVerification`（第 990 行）仅检查 `figures` 与 `totals` 组成的 `declared`。只要同时附带 1 条合法 `figures`（如 `{ label: "阶段", value: 1, script: "1" }`），`trust` 即升为 `'host-recomputed'`，整张表头在阅读器中被渲染成绿色机械复核通过。
2. 第 993 行 `rows.map(row => (verifiedLabels.has(row.label) ? { ...row, ok: true } : ...))` 仅按 `row.label` 字符串匹配，导致任意 `checks[]` 行只要与某条已核验 `figure`/`total` 同名，就会继承 `"ok": true`。
3. 第 940-954 行遇到格式非法的 `figures`/`totals` 条目（如字符串 `"1,000"`）时直接 `continue` 跳过而非降级 `seat-declared`。

## 复现
1. 在交付包内写入 `README.md`（正文含数字 `1`）及 `verification.json`：`{ summary: "100% 宿主机械复核通过", checks: [{ label: "阶段", value: "虚假净利润 ¥9,999 万 (未核验自报)", ok: false }, { label: "净利润核对", value: "盈利 500 万元", ok: true }], figures: [{ label: "阶段", value: 1, script: "1" }] }`。
2. 调用 `parseDeliverableVerification` / `GET /api/cabinet.deliverable` 与 `GET /api/cabinet.state`。
3. 观察返回 `trust === "host-recomputed"`、`verified === true`、席位伪造的 `summary` 作为绿色标题且 `checks[0]` 获 `ok: true`。

## 修复方案（候选，未选定）
- 方案 A：只要 `rec.checks` 存在任意条目或 `figures`/`totals` 存在被跳过的非法条目，整体直接降级为 `'seat-declared'`，并禁止给 `rec.checks` 行打 `ok: true`。（代价：若旧交付包同时携带装饰性 `checks[]` 与合法 `arithmetic`，将被整包降级显示。）
- 方案 B：为 `rows` 显式区分 `source: 'check' | 'figure' | 'total'`，仅允许通过算术+原文回溯的 `figure`/`total` 行带 `ok: true`，`host-recomputed` 的 `header` 由宿主按实际复算数量生成（忽略 `rec.summary`），且非法 `figures`/`totals` 条目计入降级原因。（代价：需同步微调 `rows` 结构与已有展示测试，兼容带辅助 `checks[]` 的包但不授予绿标权威。）

## 修好定义

- 仅在宿主真实复算 figures/totals 全部通过且无 ok:false 检查项或异常数字时授予 host-recomputed，禁止 checks[] 劫持与席位自写 summary 冒充。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 1）
- 关联验证套件：[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
