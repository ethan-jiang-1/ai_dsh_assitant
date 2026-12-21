---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-758：errorCode 字典与宿主实际发射不闭合 + 76 处 `ok:false` 响应仍无 errorCode：新 fmtErr 兜底把具体原因压成泛化句

> 严重级别：P1（字典 49 键里 `ABORTED` 与 7 个 DreamErrorCode 没有标签、`invalid` 也没有；另有 76 处 host 路由 `ok:false` 不带 errorCode，`routeErrorResponse` 连 CabinetDomainError 的 code 也不带 → fmtErr 只能按 status 说「提交内容有误」）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r6-localization.spec.ts` 8/8 绿（修前 13/13 红）· 相关 host suite 绿 ｜ 去向：none

## 抓法

合同定向探索 + 静态对账：把 `ERROR_CODE_LABELS` 的键、host 字面量 `errorCode:`、`DreamErrorCode` 联合、`routeErrorResponse` 产物逐一对账；并调 fmtErr 验证泛化兜底。脚本：`runtime/tmp/scratch/round3/i18n/errorcode-gap.mjs`。

## 现象与现场证据

- 实跑 `node runtime/tmp/scratch/round3/i18n/errorcode-gap.mjs`：
  ```
  labels 49 emitted literals 43
  emitted but unlabeled: [ 'ABORTED' ]
  DreamErrorCode emitted but unlabeled: [ 'ABORTED', 'DUPLICATE_ACTIVE_RUN', 'INTERNAL_ERROR', 'INVALID_OUTPUT', 'LEASE_LOST', 'MODEL_FAILED', 'MODEL_UNAVAILABLE' ]
  labeled but never emitted literally: [ 'escaped', 'external_confidential_denied', 'invalid_desk_dir', 'not_found', 'source_not_found', 'unreadable', 'unsupported_target_action' ]
  ```
- 另：`grep -rn "ok: false" packages/dsh-smart-assistant/src/host/routes/*.ts | grep -v errorCode | wc -l` → **76**（例如 `brain-routes.ts:439` 的 `bullet is required.`、`:318` 的 `Proposal … is not applied`）；`routeErrorResponse`（`routes/shared.ts:31-33`）返回 `{ok:false,error}` 不带 errorCode，尽管 `CabinetDomainError` 有 `code`（`host/roster-shared.ts:17-26`）。全仓 23 处 `new CabinetDomainError` 都走它。
- `core/verify/reader.ts:200/249/252` 的 `errorCode:'invalid'` 也不在字典里（见 BUG-757）。
- 例：`fmtErr(new CabinetApiError('Matter mtr-1 is archived and cannot answer pending items.', 409), 'zh')` → `当前状态已发生变化，请刷新后再试。`（丢失「已归档」原因）。

## 根因（读码确认）

- acceptance #4 的「全覆盖」只覆盖了 5 份路由里显式补的入口校验；`routeErrorResponse` 与 76 处未补的响应仍在用英文 error，新 fmtErr 在 zh 会把它们按 status 压成泛化中文（或 generic 兜底）。
- `DreamErrorCode` 8 个值只有 `INDEX_CORRUPT` 在字典里，其它 7 个（如 `DUPLICATE_ACTIVE_RUN`）走 fmtErr 时只能拿到 status 兜底。

## 复现

1. `node runtime/tmp/scratch/round3/i18n/errorcode-gap.mjs` 看未标签集合。
2. `grep -rn "ok: false" packages/dsh-smart-assistant/src/host/routes/*.ts | grep -v errorCode | wc -l` → 76。
3. 读 `routes/shared.ts:31-33` 的 routeErrorResponse（不读 CabinetDomainError.code）。

## 修复方案（候选，未选定）

- 方案 A：`routeErrorResponse` 把 CabinetDomainError 的 code 映射为 errorCode（NOT_FOUND→not_found, CONFLICT→conflict, INVALID→invalid），并给 `errorCode` 字典补上 `invalid` 与 DreamErrorCode 标签（代价：小，但要写映射）。
- 方案 B：给 76 处 `ok:false` 响应逐项补 errorCode（代价：大，但彻底）。
- 方案 C：在 `fmtErr` 侧保留原始英文 detail 作为副标题（代价：与「不露英文」目标冲突，要产品裁决）。

## 修好定义

- 值域：字典补齐 `invalid` / `conflict` / `ABORTED` / `MODEL_UNAVAILABLE` / `MODEL_FAILED` / `INVALID_OUTPUT` / `LEASE_LOST` / `DUPLICATE_ACTIVE_RUN` / `INTERNAL_ERROR`；`routeErrorResponse` 把 CabinetDomainError 的 NOT_FOUND/CONFLICT/INVALID 映射为 `not_found`/`conflict`/`invalid`。`tests/core/round3-r6-localization.spec.ts` 的 `it('BUG-758 errorCode dictionary covers invalid/conflict/ABORTED/DreamErrorCode and routeErrorResponse emits it')`。
- 表示：`fmtErr({errorCode:'invalid'},'zh')` 不再落泛化兜底；`routeErrorResponse` 的 JSON 带 errorCode。
- 时序：路由 catch → routeErrorResponse → 客户端 fmtErr 同一字典。
- 相反证据：既有 `fmtErr` / `chinese-locale-purity` / host route 测试继续绿。
- 残余：76 处静态 `ok:false` 仍以 status fallback 中文呈现（不丢结构，但未逐条补码）；已在本轮收口里记为剩余。

## 修复落地（2026-12-21）

- 变更：`client/contract/i18n.ts` 的 ERROR_CODE_LABELS 补 9 个键；`host/routes/shared.ts` 的 routeErrorResponse 映射 CabinetDomainError.code。
- 回归：新增 BUG-758 it（修前红 → 修后绿）。
