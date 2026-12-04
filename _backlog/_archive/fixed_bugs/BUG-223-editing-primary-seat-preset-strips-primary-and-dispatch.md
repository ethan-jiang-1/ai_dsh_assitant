---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-223：编辑主理人席位切换能力档位时剥离 `primary: true` 且清零 `canDispatch`，导致全幕僚团彻底丧失调度能力

> 严重级别：P1（主席位被降格成不可调度的断网/外联专席，全团 `canDispatch: true` 归零，立项与派单能力彻底瘫痪）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore2.mjs`）：
   - 进入「我的幕僚」，点击主入口席位（`chief`）右上角菜单 →「编辑席位」；
   - 将「能力档位」下拉框从「综合协调档」改为「内密核算档」（`cabinet-sealed`）并点「保存」；
   - `POST /api/cabinet.seat` 成功返回并自动开启新篇章，且界面弹出绿色提示「席位已保存，已自动开启新篇章并迁移日程以切换能力档位。」；
   - 随即查询 `GET /api/cabinet.state`：`seats` 变为 `[{"id":"chief","preset":"cabinet-sealed","canDispatch":false},{"id":"secretary","preset":"cabinet-general","canDispatch":false},...]`，`primarySeatId: "chief"`，`chief.primary` 字段已消失，全团所有席位 `canDispatch` 均为 `false`。
2. 此时用户仍被导向 `chief`（「私人主理人」）会话作为主页，但主理人既没有 `cabinet_open_matter` 也没有 `cabinet_ask` 工具，无法交办任何事务。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L187) 在编辑表单切换 `preset !== 'cabinet-general'` 时直接将 `canDispatch` 强制设为 `false`（且表单不提示主席位不可降档）；
- [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L587-L600) `handlePostSeat` 更新席位时写 `...(nextPreset === 'cabinet-general' && existingPrimary === true ? { primary: true } : {})`，当主席位切到非 `cabinet-general` 时既未拦截也未迁移 `primary`，直接剥离 `primary: true` 并保存 `canDispatch: false`；
- 而 [`resolvePrimarySeat`](../../../packages/dsh-smart-assistant/src/client/api.ts#L143-L146) 在全团无人有 `primary === true` 或 `canDispatch === true` 时兜底返回 `en[0]`（即已被剥权降格的 `chief`）。

## 复现

1. 打开「我的幕僚」，对带有「主入口」标签的主席位点击「⋯ → 编辑席位」。
2. 将「能力档位」改为「内密核算档」或「情报外联档」，点击「保存」。
3. 查询 `/api/cabinet.state` 或查看 `cabinet.yaml`：主席位已变成 `canDispatch: false` 且无 `primary: true`，全幕僚团无任何席位可调度。

## 修复方案（候选，未选定）

- **方案 A（前端禁用 + 后端硬拦截）**：在 `cabinet-panel.ts` 编辑主席位时禁用变更「能力档位」和取消「允许跨席调度」（注明主入口席位固定为综合协调档），同时在 `cabinet-routes.ts` 对 `existing.primary === true` 拒绝降档或取消 `canDispatch` 返回 400/409（代价：主席位档位不可变更，符合产品「唯一主理人统筹」定位）。
- **方案 B（仅在另有可接替 `cabinet-general` 席位时允许变更并显式指定新主理人）**：编辑前校验是否至少保留一个 `primary: true && canDispatch: true` 席位（代价：需新增主理人移交 UI 与轮转确认，复杂度较高）。

## 修好定义

- 后端 `/api/cabinet.seat` 对 `primary === true` 席位拒绝停用、降档非 `cabinet-general` 或关闭 `canDispatch`（返回 `409` 并保持 `cabinet.yaml` 不变）；前端编辑主入口席位时禁用「能力档位」与「允许跨席调度」控件。
- 回归测试覆盖 API 与前端表单：主席位无法被降档或剥离 `primary`/`canDispatch`。

## 验收证据

- [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts)、[cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 与 [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) / [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：前端禁用主席位档位与调度切换，后端对违例编辑/停用返回 409。
