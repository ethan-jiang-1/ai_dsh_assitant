---
status: 排查中
severity: P1
opened: 2026-12-02
---

# BUG-169：外部不可信来源记忆冲突（`untrusted: true`）在 AmbientDock、「TA 记得的」与「我的幕僚→档案与冲突」三处可一键覆写落盘，完全绕过 `NRiskConfirm` 风险弹窗

> 严重级别：P1（不可信外源记忆防投毒二次确认防线在三处 UI 入口与后端路由被绕过）｜发现：2026-12-02（RE-03 探索式测试 E4 隔离真 WebUI + Chrome CDP 实测确认）｜状态：排查中

[security.md](../../docs/contracts/security.md) §一.6 要求外部不可信来源的记忆覆盖必须经主人显式二次风险确认后才可落盘。「记忆与成果」面板已为此挂载 `NRiskConfirm` 强确认弹窗，但实测证明其他三处暴露冲突采纳按钮的 UI 表面均直接跳过风险弹窗一键落盘，且服务端 `POST /api/cabinet.conflict` 也未校验任何显式风险确认标志。

## 现象与现场证据

运行 `node runtime/tmp/explore/e4-webui-cdp/live-e4-walk-v2.mjs` 与 `live-e4-walk-v3.mjs`（隔离真实 `dsh web` + 无头 Chrome CDP + 磁盘 `USER.md` 对账）：

- **正对照（「记忆与成果」面板，Probe M）**：点击 `untrusted: true` 冲突的「采纳新规矩」→ 弹出 `NRiskConfirm`（`dialogsBefore: 0, dialogsAfter: 1`），确认前磁盘未改写（`blockedUntilConfirmed: true`）。
- **绕过 1 — AmbientDock（Probe A）**：浮条显示 `采纳新规矩「...」？ 1/4 采纳 保留原样`，**无任何外部不可信来源标识**；单击 `采纳`（`dsha-dock-conflict-accept`）立刻将不可信外源主张写入 `<cabinetHome>/USER.md`（`untrustedClaimWrittenToDisk: true`, `conflictStatusOnDisk: "accept_proposed"`）。
- **绕过 2 — 伴随页签「TA 记得的」（Probe D1）**：单击 `采纳新规矩` 无任何弹窗（`dialogsBefore: 0, dialogsAfter: 0`），立即覆写 `<cabinetHome>/USER.md`。
- **绕过 3 — 「我的幕僚 → 档案与冲突」（Probe G1）**：虽然卡片上标出了 `外部/不可信来源` 标签，但单击 `采纳新观察` 同样零弹窗直接覆写 `<cabinetHome>/USER.md`。

## 根因（读码确认）

- 仅 [memory-hub-panel.ts:53-60](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L53-L60) 检查 `if (c.untrusted) { setRiskConflict(c); setRiskAck(false); return }` 拦截并弹出 `NRiskConfirm`；
- 以下三处表面直接一键调用 `store.resolveConflict(c.id, 'accept_proposed')`：
  1. [ambient-dock.ts:102-106](../../packages/dsh-smart-assistant/src/client/ambient-dock.ts#L102-L106)
  2. [session-views.ts:225-231](../../packages/dsh-smart-assistant/src/client/session-views.ts#L225-L231)
  3. [cabinet-panel.ts:96-103, 220](../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L96-L103)
- 同时服务端 [cabinet-routes.ts:519-548](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L519-L548) 未对 `target.untrusted === true` 要求显式 `confirmUntrusted: true` 确认字段。

## 复现

1. 在 `<cabinetHome>/shared/conflicts.json` 写入一条 `"untrusted": true` 且 `targetFile: "USER.md"` 的待决冲突。
2. 在客厅 AmbientDock、客厅「TA 记得的」页签、或「我的幕僚 → 档案与冲突」任一处单击「采纳 / 采纳新规矩 / 采纳新观察」。
3. 观察：无 `NRiskConfirm` 弹窗出现，磁盘 `<cabinetHome>/USER.md` 已被直接写入外部不可信主张。

## 修复方案（候选，未选定）

- **方案 A（推荐：后端强校验 + 前端统一收口）**：`POST /api/cabinet.conflict` 对 `target.untrusted === true && resolution === 'accept_proposed'` 要求显式 `confirmUntrusted: true`（否则返回 `400`/`403`）；在 `ambient-dock.ts`、`session-views.ts`、`cabinet-panel.ts` 均接入 `NRiskConfirm` 或对 `untrusted: true` 改为「前往核对 →」跳至「记忆与成果」面板统一走 `NRiskConfirm`，并在 AmbientDock 补齐不可信来源标识。代价：前后端双防线一致，彻底消除遗漏表面。
- **方案 B（仅前端收口跳转）**：将三处表面上 `untrusted: true` 冲突的直接采纳按钮替换为跳往 `CABINET_MEMORY_PANEL_ID` 核对。优点：客户端体积最薄、单一审核入口；缺点：未在服务端 API 加硬校验。
