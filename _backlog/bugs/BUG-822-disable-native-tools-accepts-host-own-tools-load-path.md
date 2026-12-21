---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-822：加载期 `disableNativeTools` 接受 host-own 工具（如 `cabinet_ask`）：API 拒、预览说不存在、宿主仍挂载

> 严重级别：P2（validateSeatCapabilities 加载/校验缝只检查 run_code 与 TOOL_NAME_RE，接受 disableNativeTools:['cabinet_ask']；宿主 seat 更新 API 的 unsupportedNativeToolNames 明确拒绝 host 工具。手写 cabinet.yaml 后预览不含 cabinet_ask，但宿主仍按 canDispatch 挂载，prompt 段却被删）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
