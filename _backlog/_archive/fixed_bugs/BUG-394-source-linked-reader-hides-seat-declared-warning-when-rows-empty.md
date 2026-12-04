---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-394：`SourceLinkedReader` 在 `verificationRows` 为空时隐藏 `seat-declared` 降级警告与 `trustReason`

> 严重级别：P1（`verify.json` 损坏/截断/格式非法被宿主降级时，溯源阅读器完全静默隐藏降级警告与原因）｜发现：2026-12-05（Charter 5 真实 Chrome CDP 探索 + API 对账复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L884-L907)
  - [`packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts`](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts#L13-L49)
- 跑过：`runtime/tmp/scratch/charter-5/probe-adversarial.mjs`（注入被截断 JSON 的 `verify.json` 与 `checks: "not-an-array"` 的交付包）
- 看到输出：
  - `GET /api/cabinet.deliverable` 明确返回 `{ rows: [], trust: 'seat-declared', trustReason: 'verify.json JSON 损坏或被截断，无法机械核验（已降级为席位自报）' }` 与 `'verify.json checks 字段格式非法，已降级为席位自报'`；
  - 浏览器打开 `SourceLinkedReader` 后 DOM 实测：`hasVerHead: false`、`verHeadText: null`、`hasTabEvidence: false`（`算术表与原文行号` 页签与 `dsha-reader-verification-head` 警告条均完全消失）。

## 根因（读码确认）
`cabinet-routes.ts:884-907` 在 `verify.json` 损坏、非对象或 `checks` 字段非法时，刻意返回 `{ rows: [], trust: 'seat-declared', trustReason: '...' }` 以提示用户该交付未通过机械核验。但 `SourceLinkedReader`（`source-linked-reader.ts:13,41`）在窄栏与宽栏两处都把 `reader.verificationRows.length > 0` 当成渲染条件——分别用它控制 `hasEvidence`（决定「算术表与原文行号」页签是否出现）和 `dsha-reader-verification-head` 警告条是否渲染，致使 `rows` 为空时降级原因被彻底吞掉。

## 复现
1. 在交付包内放入截断的 `verify.json`（如 `{ "summary": "ok", "checks": [`）或 `checks` 非数组的结构。
2. 在 Web UI 打开该交付包的右栏 `SourceLinkedReader`（窄栏或宽栏模式）。
3. 观察 `GET /api/cabinet.deliverable` 已带回 `trust: 'seat-declared'` 与 `trustReason`，但界面没有任何「席位自报 / 损坏」警告。

## 修复方案（候选，未选定）
- 方案 A：只要 `reader.verificationTrust !== undefined || reader.verificationTrustReason !== undefined` 即在 `SourceLinkedReader` 渲染核验状态条（并将 `seat-declared` + `trustReason` 同步透出到阅读器摘要区顶部而非仅藏在第二页签），同时让 `hasEvidence` 包含 `reader.verificationTrust !== undefined`。（代价：无论窄栏还是宽栏用户打开即见降级告警；摘要区增加一行状态提示。）
- 方案 B：仅将 `source-linked-reader.ts:13` 与 `:41` 的 `reader.verificationRows.length > 0` 放宽为包含 `reader.verificationTrust === 'seat-declared' || reader.verificationTrustReason !== undefined`。（代价：仅 2 行改动，但窄栏用户仍需切换至「算术表与原文行号」页签才能看到告警。）

## 修好定义

- SourceLinkedReader 在 verificationRows 为空且 verificationTrust === "seat-declared" 时仍渲染降级警告条与 trustReason。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 1）
- 关联验证套件：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
