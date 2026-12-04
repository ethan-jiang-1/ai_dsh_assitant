---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-286：`cabinet_open_matter` 复用已有专事时跳过 `contextFiles` 机密污点检查，新建路径亦忽略席位 `authorizedDirs`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（从干净客厅往干净已有专事追加机密 `contextFiles` 时不置 `confidentialRead`，且新建专事未校 `authorizedDirs` 与大小写折叠）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2027-L2056) 复用分支把 `input.contextFiles` 拼入 `followup` 文本，却完全未检查这些路径是否落在 `confidentialDir` 或他席授权目录。
2. 新建分支第 2108–2115 行仅比对 `host.confidentialDir`（未包含 `ifc-hooks.ts:466-479` 同级认定的 `seat.authorizedDirs` 且未按平台折叠大小写）。

## 根因（读码确认）

- `BUG-179` 仅覆盖了新建专事和 `confidentialDir` 的直接匹配，遗漏了复用路径和席位私有授权目录。

## 复现

1. 先开干净专事 `Q4复盘`，再从干净客厅调 `cabinet_open_matter({ title: 'Q4复盘', brief: '参考附件', contextFiles: ['.../shared/confidential/payroll.csv'] })`。
2. 查看 `host.taint.effective(matter.sessionId).confidentialRead` 仍为 `false`。

## 修复方案（候选，未选定）

- **方案 A**：抽出共享 `markMatterContextTaint(matterSid, contextFiles)`，复用与新建两路径同步校验 `confidentialDir` 与全部非只读/机密 `authorizedDirs`（带规范化及大小写折叠）。
- **方案 B**：对 `contextFiles` 中的外部机密路径在 `cabinet_open_matter` 的 `pre-execute` 阶段直接交由 `checkHardGuardSync` 同步校验（代价：需解析工具参数数组字段）。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
