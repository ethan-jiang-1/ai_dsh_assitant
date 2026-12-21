---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-822：加载期 `disableNativeTools` 接受 host-own 工具（如 `cabinet_ask`）：API 拒、预览说不存在、宿主仍挂载

> 严重级别：P2（validateSeatCapabilities 加载/校验缝只检查 run_code 与 TOOL_NAME_RE，接受 disableNativeTools:['cabinet_ask']；宿主 seat 更新 API 的 unsupportedNativeToolNames 明确拒绝 host 工具。手写 cabinet.yaml 后预览不含 cabinet_ask，但宿主仍按 canDispatch 挂载，prompt 段却被删）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r6-*.spec.ts 31/31 绿（修前 24 红） ｜ 去向：none

## 抓法

双入口差分：纯核 validateSeatCapabilities 与宿主 API 的允许集不同步；直调 validate + effectiveToolSetForSeat。

```
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-disable-host-tool.ts
```

## 现象与现场证据

```
validateSeatCapabilities(disableNativeTools:[cabinet_ask]) = ok
effectiveToolSet includes cabinet_ask? false
```

- `core/roster/capabilities.ts:139-155` 只禁 run_code；`host/routes/state-and-seat.ts:551-565` 的 unsupportedNativeToolNames 删 HOST_OWN_TOOLS（API 会判 invalid_capabilities）。
- `host/tool-policy-hooks.ts:161,214-224` 的 ensurePromptGuard 按 denyNative 删 `tool:cabinet_ask` 段；computeAllowedInherited 跳过 HOST_OWN_TOOLS，宿主仍挂载该 host 工具。
- 相反证据：`roster-and-rotation.spec.ts:1126-1192` 只测 calc/sessionRecall/run_code 拒绝；合同 presets.md 说 host-own 工具由专用开关控制。

## 根因（读码确认）

- 纯核 validator 与宿主 API 允许集不同步；加载 cabinet.yaml 不过宿主 API，故 host-own deny 合法进入。

## 复现

1. `validateSeatCapabilities({tools:{disableNativeTools:['cabinet_ask']}}, 'cabinet-general', 'seat')` → ok。
2. 该 seat（canDispatch:true, primary:false）的 `effectiveToolSetForSeat(seat).has('cabinet_ask')` → false。
3. 写进 cabinet.yaml 加载成功；宿主 API 同值提交会 400（unsupportedNativeToolNames）。
4. resolveEffectiveCapabilities 的 denyNativeTools 含 cabinet_ask → ensurePromptGuard 删 tool 段，但 host-own 工具仍注册。

## 修复方案（候选，未选定）

- 方案 A：把 HOST_OWN_TOOLS 与 run_code 的拒绝下移到纯核 validateSeatCapabilities（代价：capabilities.ts 增加 import，但 core 已依赖 tool-catalog）。
- 方案 B：加载期把 disableNativeTools 收敛为 restrictableNativeToolsForPreset(preset) 的交集（代价：静默丢弃手写项）。
- 方案 C：effectiveToolSetForSeat 不再 delete host-own（代价：与 preview 语义/测试可能冲突）。

## 修好定义

- **值域**：`validateSeatCapabilities({ tools: { disableNativeTools: [...] } })` 对 host-own 名（`cabinet_ask` / `cabinet_calc` / `session_recall` / `kb_search` / `remember_preference` / `revise_memory` / `cabinet_open_matter` / `read_document` / `verify_deliverable`）返回 `corrupt`；本档可 restrict 的原生工具（general 的 `schedule_create`、external 的 `web_search`、sealed 的 `read`）仍 ok；`run_code` 仍拒。→ `tests/core/round4-r6-roster-config.spec.ts` 的 `BUG-822 值域: validateSeatCapabilities rejects host-own tools in disableNativeTools`。
- **表示**：同一 host-own 名经宿主 API 与纯核加载缝现在同一判定（都拒）；合法 deny 的席位 `effectiveToolSetForSeat` 仍含 `cabinet_ask`（canDispatch 专用开关控制，预览与宿主挂载一致）。→ 同文件 `BUG-822 表示: the load seam and the effective preview agree that cabinet_ask is not denyable`。
- **时序**：不适用——`validateSeatCapabilities` 是纯同步校验，无状态、无副作用。
- **相反证据**：`tests/core/roster-and-rotation.spec.ts` 的 `P2 enforces 3-tier physical capability ceilings…`、`tests/host/cabinet-composition.spec.ts` 的 `S2 Rung 4: disableNativeTools prunes preset-ancestor tools…`、`tests/host/cabinet-host-hmr-safety.spec.ts` 的 apply_patch deny 用例继续绿；`tests/host/cabinet-routes.spec.ts` 的 BUG-659 tier-switch 收敛用例原先用 host-own `session_recall` 作样本，因新校验在收敛前就拒绝，已改用跨档原生 `schedule_create`，仍断言收敛行为（`convergedDisableNativeTools`）。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/roster/capabilities.ts` 引入 `HOST_OWN_TOOLS`（`../ifc/tool-catalog.ts`），`validateSeatCapabilities` 对 `disableNativeTools` 中的 host-own 名返回 `corrupt`（与宿主 `unsupportedNativeToolNames` 允许集对齐）。
- 回归：`tests/core/round4-r6-roster-config.spec.ts` 的 2 个 `BUG-822 …` it（修前红 → 修后绿）；`tests/host/cabinet-routes.spec.ts` 收敛用例改 `schedule_create` 后 23/23 绿。修前 5 文件 24 红 / 7 绿，修后 31/31 绿；全量 core 57 files / 407 tests 绿，相邻 host 绿。
