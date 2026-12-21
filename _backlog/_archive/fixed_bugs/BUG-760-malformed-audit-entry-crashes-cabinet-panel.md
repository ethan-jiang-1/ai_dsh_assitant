---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-760：缺 `detail`/`toolName` 的审计记录让「安全记录」页抛 TypeError：新增的 `localize*` 对不可信 JSONL 字段直接 `.trim()`

> 严重级别：P1（`readIfcAuditEntries` 只校验 `kind` 是 string 就收下对象；c90f68b 新加的 `localizeAuditDetail`/`localizeToolName` 对 `detail`/`toolName` 无保护 `.trim()` → 点安全记录 tab 整棵 React 树抛错）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r6-localization.spec.ts` 8/8 绿（修前 13/13 红） ｜ 去向：none

## 抓法

合同定向探索：向 `state.auditTail` 喂一条只含 `{kind}` 的记录（readIfcAuditEntries 的接受形状），渲染 CabinetPanel 并点「安全记录」tab。探针：`tests/client/zz-round3-probe2.spec.ts`（本轮临时，未入库）。

## 现象与现场证据

- `core/ifc/audit.ts:44-53` 的 `readIfcAuditEntries` 只做 `typeof obj.kind === 'string'` 就 push（它自称 "Skip torn trailing line rather than crashing audit viewer"）。
- c90f68b 新增调用：`client/contract/i18n-labels.ts:197` `localizeToolName` 的 `const clean = toolName.trim()`、`:221` `localizeAuditDetail` 的 `const raw = detail.trim()`。
- 探针实跑：
  ```
  detail throws: TypeError: Cannot read properties of undefined (reading 'trim')
  tool throws: TypeError: Cannot read properties of undefined (reading 'trim')
  click render error: TypeError: Cannot read properties of undefined (reading 'trim')
  panel text: (空)
  ```
  （`click` 是点 `[data-testid="dsha-cab-tab-audit"]` 之后；整个面板渲染树被卸载为空。）
- 旧代码 `td(e.toolName)` / `td(e.detail)` 只会渲染空值，不会抛。

## 根因（读码确认）

- 审计 JSONL 是磁盘上可被外部改动/旧版本写入的不可信输入；`readIfcAuditEntries` 已经只做最小校验，新增的 localize helper 假定字段必为 string 并直接 `.trim()`，把「一条坏记录」放大为「整个幕僚面板白屏」。
- 同批新增的 `localizeSeatDisplayName` 等也有类似假设（`seatId` 缺失时 CJK_RE.test(undefined) 不抛，但 `toolName/detail` 会抛）。

## 复现

1. 构造 state：`auditTail: [{ kind: 'tool-policy-ask' }]`（其余字段缺失），`store.refresh(true)`。
2. 渲染 `createCabinetPanel(ctx, store)` 并点 `dsha-cab-tab-audit`。
3. 观察 `TypeError: Cannot read properties of undefined (reading 'trim')`，面板 textContent 变空。

## 修复方案（候选，未选定）

- 方案 A：`localizeToolName` / `localizeAuditDetail` 等对非 string 入参先判 `typeof !== 'string'` → 返回 `''` 或占位；同时 readIfcAuditEntries 丢弃缺 detail/toolName 的记录（代价：小）。
- 方案 B：给 audit entry 加 schema 校验，坏行直接跳过并在日志里 warn（代价：写校验器）。
- 方案 C：UI 层用 ErrorBoundary 兜住单行（代价：治标）。

## 修好定义

- 值域：`localizeToolName(undefined)` / `localizeAuditDetail(undefined)` 等非 string 入参 → 返回空串而不抛 TypeError；正常 string 路径不变。`tests/core/round3-r6-localization.spec.ts` 的 `it('BUG-760 localize helpers tolerate missing audit fields (malformed JSONL)')`。
- 表示：缺字段的审计行不再把整个 CabinetPanel 打空。
- 时序：渲染/点安全记录 tab 均不抛。
- 相反证据：`tests/client/chinese-locale-purity.spec.ts` 的 audit 渲染仍绿。

## 修复落地（2026-12-21）

- 变更：`client/contract/i18n-labels.ts` 的 `localizeToolName` / `localizeAuditDetail` 开头加 `typeof !== 'string'` 守卫。
- 回归：新增 BUG-760 it（修前红 → 修后绿）。
