---
status: 已修
severity: P2
opened: 2026-12-25
source: e2e
classes: [M12]
---

# BUG-1089：J12 的「double-click single-flight」只记绿没有断言，元素缺失也照样 ok

> 严重级别：P2（测试假绿）｜发现：2026-12-25（e2e 审计）｜状态：已修 ｜ 审查：agent — 断言在 client happy-dom 层看单飞，E2E 不再假声称 ｜ 去向：none

## 抓法

J1–J12 下沉审计时读 `probes/cdp/webui-frozen-journeys.ts` J12 收尾段（约 884–898 行）：它清掉草稿后对 `dsha-input-depth-quick` 连续 `click(); click()`，随后只 `await delay(250)` 就 `journeyResults.push({ id: 'J12', ..., ok: true, title: '... concurrent double-click single-flight' })`。没有断言第二次点击是否真的被单飞、也没有检查点击前后的请求/状态差异；若 `toggle` 元素不存在，`if (toggle instanceof HTMLElement)` 直接跳过，仍记 ok。

## 最早可拦截层

client spec（happy-dom）已能看单飞（`useBusyLock` 等先例）；J12 只应留真浏览器接线。修时先补 client 断言，再从 J12 标题里删掉该声称。

## 现象与现场证据

- `probes/cdp/webui-frozen-journeys.ts` J12 末段：无 `waitFor` / 断言（只靠最终全局 `failedRequests=0` 兜底；0 个 409 不能证明单飞）。
- 标题 `J12 ... concurrent double-click single-flight` 声称的失败类没有被观察到。
- 审计记录：`_backlog/_archive/research/261225-story-e2e-exploration/261225-downshift-audit.md`（附：审计发现的质量缺口）。

## 根因（读码确认）

- 断言缺失 + 元素缺失被 `instanceof` 静默放过；`delay(250)` 后无条件 ok。

## 复现

1. 读 `probes/cdp/webui-frozen-journeys.ts` 约 884–898 行；
2. 在隔离 e2e 世界删掉 `dsha-input-depth-quick`（或点两次但不产生可观测差异）后跑 J12：仍会记录 ok。

## 修复方案（候选，未选定）

- 方案 A：给双点前后加可观测断言（如只产生一次 `setTurnIntent` 调用 / 只发一次请求 / 最终 depth 为 quick 而不是来回翻），元素缺失 fail-loud。
- 方案 B：把这条检查下沉到 client spec（happy-dom 的 `useBusyLock` / 单飞测试已有先例），从 J12 标题里删掉该声称。

## 修好定义

- 值域：`useBusyLock` 持有期同步双点只发 1 次 `api/cabinet.turn-intent`（client spec 断言 `intentCalls.length === 1`）；J12 标题不再声称 single-flight。
- 表示：断言数的是 store 的 intent 调用（`intentCalls`），不是 DOM 文案。
- 时序：同 tick 两次 click → 第一次拿锁、第二次被 `lock.current` 挡回 → 只 1 个 POST。
- 相反证据：原 J12 段只有 `click(); click()` + `delay(250)` + 记 ok；`cabinet-ui-slots.spec.ts` 已有 Controls 测试与 `intentCalls` 采集；`useBusyLock` 锁是既有行为。
- 升维：client happy-dom 能看单飞；J12 只留浏览器接线。把断言放回 client spec，删掉 E2E 的假声称。
- L1重构：把「双点单飞」的保证从无断言的 E2E 标题下沉到 client 级断言（`cabinet-ui-slots.spec.ts` 的 composer-controls 测试），J12 标题删去该声称。

## 修复落地证据

- 修复：`tests/client/cabinet-ui-slots.spec.ts` 的 composer-controls 测试新增同步双点 quick → `intentCalls.length === 1`（`depthMode: 'quick'`）；`probes/cdp/webui-frozen-journeys.ts` 的 J12 标题删去「concurrent double-click single-flight」并注明已下沉到 client spec。
- 绿：`pnpm exec tsx checks/test/run.ts --lane spec cabinet-ui-slots` → 30 passed / 30（35.7s）；`pnpm cdp:journeys` 12/12；`pnpm typecheck` 5/5；`pnpm lint` 0。
- 审查：agent — 断言在 client happy-dom 层看单飞，E2E 不再假声称。
