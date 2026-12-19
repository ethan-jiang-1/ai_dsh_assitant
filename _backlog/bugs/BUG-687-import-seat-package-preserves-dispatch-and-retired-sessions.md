---
status: 排查中
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-687：importSeatPackage 未剥离或拒绝 canDispatch、canConsult 与 retiredSessionIds

> 严重级别：P0（导入外部席位包可直接提权跨席派单（含 cabinet-sealed））｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

合同定向探索：用 tsx 临时脚本导入含 `canDispatch: true` / `canConsult: ['fin']` / `retiredSessionIds` 的席位包，实跑 `importSeatPackage` 返回完整保留的提权字段。

## 现象与现场证据
- 读码检查 [portability.ts](../../packages/dsh-smart-assistant/src/core/roster/portability.ts#L251)。
- 实跑 PoC（`P9_import_priv`）：向含 `fin`（`cabinet-sealed`）的幕僚团导入声明 `canDispatch: true, canConsult: ["fin"], retiredSessionIds: ["old-sess-1"]` 的席位包，返回 `{ canDispatch: true, canConsult: ["fin"], retired: ["old-sess-1"] }`。

## 根因（读码确认）
- `importSeatPackage` 仅剥离了 `primary`、`currentSessionId` 和 `authorizedDirs`，遗漏了同样属于本机拓扑授权与运行态身份的 `canDispatch`、`canConsult` 与 `retiredSessionIds`。

## 复现
1. 准备含 `canDispatch: true`、`canConsult: ["fin"]`、`retiredSessionIds: ["old-sess-1"]` 的外部席位包。
2. 调用 `importSeatPackage`（或 `pnpm cabinet:import-seat`），检查生成的 `cabinet.yaml` 保留了全部提权字段。

## 修复方案（候选，未选定）
- 方案 A：`importSeatPackage` 强制重置 `canDispatch: false`、`canConsult: []` 并删除 `retiredSessionIds`（导出侧同步剥离运行态 `retiredSessionIds`）（代价：导入后若确需派单权限需手动开启）。
- 方案 B：默认拒绝含 `canDispatch: true` 或非空 `canConsult` 的导入包，仅在显式 `--allow-dispatch` 标志下放行（代价：增加 CLI 参数复杂度）。
