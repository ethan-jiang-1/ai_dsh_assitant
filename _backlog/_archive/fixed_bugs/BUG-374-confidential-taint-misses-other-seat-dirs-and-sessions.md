---
status: 已修
severity: P0
opened: 2026-12-05
---

# BUG-374：`confidentialRead` 污点漏追他席 `authorizedDirs`、`advisors/<sealed>/` 与 `<dshHome>/sessions/`，致机密数据无审批直出外联席

> 严重级别：P0（Lite-IFC 机密读污点追踪漏网，机密资料可经 `cabinet-general` 无审批卡直传 `cabinet-external`）｜发现：2026-12-05（Charter 1 源码审计 + 真实宿主 `tsx` 复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/host/ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L485-L510)
  - [`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2285-L2297)
  - [`docs/contracts/security.md`](../../../docs/contracts/security.md)
- 跑过：`TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/scratch/charter-1/repro-bugs.ts`
- 看到输出：
  - `chief`（`cabinet-general`，按示范名册 `authorizedDirs: []`）读取内密席 `finance`（`cabinet-sealed`）的 `authorizedDirs` 与 `<cabinetHome>/advisors/finance/MEMORY.md` 均成功（`isError = false`）；
  - 读后 `chief.taint` 仍为 `{ untrustedInput: false, confidentialRead: false, ... }`；
  - 随后 `chief` 调用 `cabinet_ask(to="research")`（`cabinet-external` 具备 `tool-web`）被 `Lite-IFC` 判为 `decision.kind = allow`（免审批直放）。

## 根因（读码确认）
[`docs/contracts/security.md`](../../../docs/contracts/security.md) §一.5 明确规定：读取 `shared/confidential/`、**任何显式授权私有目录**、或接收 `cabinet-sealed` 内容时必须立即置位 `confidentialRead`。但 `ifc-hooks.ts:489` 构造 `privateDirs` 时仅取当前调用席位自己的 `seat.authorizedDirs`，完全遗漏名册中其他席位（尤其是 `cabinet-sealed` 席）的 `authorizedDirs`、非外联席私有目录 `<cabinetHome>/advisors/<id>/` 以及 `<dshHome>/sessions/`（`roster-bridge.ts:2289` 的 `applyMatterContextAndOriginTaint` 也只查 `originSeat.authorizedDirs`，存在同源遗漏）。

## 复现
1. 按默认编成由 `chief`（`cabinet-general`，无私有目录）读取 `finance`（`cabinet-sealed`）的 `authorizedDirs` 文件或 `<cabinetHome>/advisors/finance/MEMORY.md` / `<dshHome>/sessions/*.jsonl`。
2. 观察 `chief` 的 `host.taint.effective(...)` 仍为 `confidentialRead: false`。
3. 由 `chief` 调用 `cabinet_ask` 向 `cabinet-external`（带公网访问）派单，观察未触发原生 SHA-256 审批卡直接放行 `allow`。

## 修复方案（候选，未选定）
- 方案 A：在 `ifc-hooks.ts:489` 与 `roster-bridge.ts:2289` 统一汇总名册全部席位的 `authorizedDirs`、全部非外联席位 `<cabinetHome>/advisors/<id>/` 以及 `<dshHome>/sessions/`（macOS/Windows 保持大小写折叠归一），命中共置 `confidentialRead`。（代价：与 `security.md` §一.5 及 `session_recall` 的判污口径完全对称，遍历小规模名册开销可忽略。）
- 方案 B：将跨席私有目录范围限定为 `shared/confidential/` + `cabinet-sealed` 席位 `authorizedDirs`/`advisors/<id>/` + `sessions/`（允许 `cabinet-general` 间共享普通授权目录不打污点）。（代价：可减少两个普通席共用半公开目录时的误报，但需管理员确保涉密授权目录仅配给 `cabinet-sealed`。）

## 修好定义

- confidentialRead 全量纳入所有非外联席位 authorizedDirs、advisors/<id>/ 与 sessions/，且大小写折叠路径匹配防止跨盘污点漏检。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 2）
- 关联验证套件：[ifc-taint-hardening.spec.ts](../../../tests/host/ifc-taint-hardening.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
