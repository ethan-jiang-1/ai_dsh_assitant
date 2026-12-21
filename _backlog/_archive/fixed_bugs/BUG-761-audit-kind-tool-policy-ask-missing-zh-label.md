---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-761：安全记录把 `tool-policy-ask` 原样显示成英文枚举：auditKindLabel 的映射表漏了这个真实写入的 kind

> 严重级别：P1（`host/ifc-hooks.ts` 会 append `kind: tool-policy-ask` 的审计行；`cabinet-panel.tsx:132-145` 的 map 没有它 → `auditKindLabel` 落到 `return kind`，zh 表里出现 `tool-policy-ask / 待问询`）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/client/round3-r6-zh-render.spec.ts` 4/4 绿（修前红） ｜ 去向：none

## 抓法

合同定向探索：枚举 `appendIfcAuditEntry` 实际写入的 kind，和 `auditKindLabel` 的 map 键做集合差；再用该 kind 的 auditTail 渲染安全记录 tab 验证。

## 现象与现场证据

- 写入面：`host/ifc-hooks.ts:385`（以及 mcp confidentialRead 审批）`appendIfcAuditEntry({ kind: 'tool-policy-ask', … })`；`core/types.ts:243-255` 的 `IfcAuditEntry.kind` 联合里也有 `tool-policy-ask`。
- 映射表 `client/panels/cabinet-panel.tsx:132-145` 有 `ifc-transfer` / `hard-deny` / `write-budget-ask` 等，但**没有** `tool-policy-ask`；`auditKindLabel` 的兜底是 `return pair ? tr(…) : kind` → 原样 `tool-policy-ask`。
- 探针实跑（auditTail 带一条 tool-policy-ask）：
  ```
  … 2026/12/21 10:00:00tool-policy-ask / 待问询 主理人 外部扩展工具 …
  ```
  （outcome 的 `asked` 有中文映射，kind 没有。）

## 根因（读码确认）

- c90f68b 的本地化把 audit 的 tool/seat/detail 都本地化了，但漏了 auditKindLabel 的 `tool-policy-ask` 这个键（它恰好是 confidentialRead 外联审批的主 kind）。
- acceptance #3 的「安全记录不出现未经白名单豁免的英文枚举」直接被违反。

## 复现

1. 用 `state.auditTail` 放 `{ timestamp, kind: 'tool-policy-ask', outcome: 'asked', seatId: 'chief', sessionId: 's', toolName: 'mcp__crm__export_deal', detail: 'Lite-IFC confidentialRead gate requires principal approval.' }`。
2. 渲染 CabinetPanel 并点安全记录 tab → 文本含 `tool-policy-ask`。
3. 或静态读 `cabinet-panel.tsx:132-145` 的 map 与 `ifc-hooks.ts:385` 的 kind 对不上。

## 修复方案（候选，未选定）

- 方案 A：在 `auditKindLabel` 的 map 加 `tool-policy-ask: ['工具策略问询', 'Tool policy ask']`（并扫一遍所有 IfcAuditEntry.kind 是否齐）（代价：小）。
- 方案 B：把 kind 映射收口到 host 产出的结构化 `kindLabel`，客户端不再维护第二份词表（代价：改数据形状）。
- 方案 C：加一条测试：遍历 `IfcAuditEntry.kind` 联合，逐项断言 `auditKindLabel(kind,'zh')` 不含 ASCII（代价：需要导出/枚举联合）。

## 修好定义

- 值域：auditKindLabel 的 map 新增 `tool-policy-ask` → 「工具策略问询」/`Tool policy ask`；其余 kind 不变。`tests/client/round3-r6-zh-render.spec.ts` 的 `it('BUG-759 / BUG-761 …')`。
- 表示：zh 安全记录不再出现 raw `tool-policy-ask`。
- 时序：渲染时按 kind 映射。
- 相反证据：既有 audit 表测试（`cabinet-ui-slots` 30/30）继续绿。

## 修复落地（2026-12-21）

- 变更：`client/panels/cabinet-panel.tsx` 的 auditKindLabel map 加 `tool-policy-ask`。
- 回归：新增 BUG-761 it（修前红 → 修后绿）。
