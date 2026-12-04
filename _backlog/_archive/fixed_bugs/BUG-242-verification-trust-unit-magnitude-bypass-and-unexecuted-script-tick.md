---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-242：`documentPrintsNumber` 混淆 `元`/`万`/`亿` 数量级且对未执行随包脚本授予 `host-recomputed` 绿标

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 当交付正文写作 `1234万元` 或 `5万亿元` 时，若 `verification.json` 声明 `value: 1234`（1,234 元，差一万倍）或 `value: 50000`（5 万，差一亿倍），`documentPrintsNumber` 仍判为命中正文，最终给出 `trust: 'host-recomputed'`（「已机械复核」）与绿色 `ok: true`。
2. 当 `verification.json` 的 `arithmetic.figures` 使用随包脚本文件名（如 `script: "calc.py"`，`calc.py` 存在且未在宿主执行，`recomputed === 0`），只要数字字符串出现在正文中，`parseDeliverableVerification` 仍将该交付标记为 `host-recomputed`（"机械复核结果"）并给该行挂上 `ok: true` 绿勾，违背 `docs/contracts/security.md` §一.6 仅存在校验不代表已复算的约束。

## 复现线索

1. 源码位置：
   - [verification-trust.ts](../../../packages/cabinet-core/src/verify/verification-trust.ts#L82-L90)：`documentPrintsNumber` 对 `万`/`亿` 变体将 `suffix` 设为空字符串 `''`（故 `"5万"` 匹配 `"5万亿"`），对纯整数的后缀 `(?![\d]|\.\d*(?:[1-9]|\.\d))` 未排除后续量词 `万`/`亿`（故 `"1234"` 匹配 `"1234万元"`）。
   - [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L854-L891) `parseDeliverableVerification`：未区分 `arithmetic.value.recomputed > 0` 与仅 `scriptExists` 通过的外包脚本，统一放进 `assessSeatVerification` 授予 `host-recomputed`。
2. 隔离 CDP 探针实测输出（`explore_r2.mjs` 构造 `calc.py` + `1234万元` / `5万亿元` 正文）：
   - `[R2] verifyTests.cVer: {"rows":[{"label":"利润（声明1234元 vs 正文1234万元）","value":"1,234","ok":true},{"label":"另一指标（声明5万 vs 正文5万亿）","value":"50,000","ok":true}],"trust":"host-recomputed"}`

## 修复方案（候选，未选定）

- 在 `documentPrintsNumber` 中：非单位变体禁止紧邻 `[万亿兆]` 量词；`万` 变体禁止紧邻 `亿`/`兆`；并结合正负号边界避免数量级错配。
- 在 `parseDeliverableVerification` 中：仅当所有声明项均经过算式求值复算（`recomputed > 0` 且不存在仅凭文件存在放行的外部脚本项）时才可授予 `host-recomputed`，存在未执行 `.py`/`.mjs` 脚本时应降级为 `seat-declared` 并说明原因。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
