---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-632：pnpm cabinet:import-seat 导入席位时静默抹除主入口席位 seat.yaml 中的全部声明式 routines

> 严重级别：P1（导入新专席附带隐蔽数据丢失：主理人原有的全部 `routines` 配置被清空）｜发现：2026-12-13（Phase 2 `cabinet:import-seat` CLI 端到端测试）｜状态：已修 ｜ 去向：none ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 使用默认 `executive-cabinet` 引导生成的 `<cabinetHome>` 中，`advisors/chief/seat.yaml` 带有声明式例程 `routines: [morning-brief]`。
- 执行标准导出后再导入命令 `pnpm cabinet:import-seat <cabinetHome> <pkgDir> --id finance-clone`（默认 `autoConnectPrimary: true`）后，CLI 退出 0，但检查 `advisors/chief/seat.yaml` 可见整个 `routines` 节被彻底抹除：

```json
{
  "importExitCode": 0,
  "importStdout": "Imported seat \"finance-clone\" (财务与数据官) into .../h13-cabinet (connectedToPrimary=true, routines=1)",
  "beforeHasRoutines": true,
  "afterHasRoutines": false
}
```

## 根因（读码确认）
[portability.ts](../../../packages/dsh-smart-assistant/src/core/roster/portability.ts#L339-L344) 在 `connectedToPrimary` 为真时回写主入口席位清单：
```ts
atomicWriteFileSync(join(dataDir, 'advisors', primary.id, SEAT_MANIFEST_FILE), serializeSeatYaml(updatedPrimary))
```
此处未像 [pack.ts](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts#L567-L586) 中的 `writeSeatYaml` 那样先读出保留原 `seat.yaml` 内的 `routines` 数组并作为第二参数传给 `serializeSeatYaml(updatedPrimary, existingRoutines)`，结果覆写时把主入口席位的全部声明式 `routines` 丢弃。

## 复现
1. 初始化一个在主入口席位 `advisors/chief/seat.yaml` 中含有 `routines` 的 `<cabinetHome>`（默认 `executive-cabinet` 即如此）。
2. 执行 `pnpm cabinet:export-seat <cabinetHome> finance <outDir>` 随后执行 `pnpm cabinet:import-seat <cabinetHome> <outDir> --id finance-clone`。
3. 对比前后 `advisors/chief/seat.yaml`，确认 `routines:` 段落已完全消失。

## 修复方案（候选，未选定）
- 方案 A：复用或提取 `pack.ts` 中 `writeSeatYaml` 的逻辑，在 `portability.ts:342` 更新主席位前先通过 `parseAndValidateSeatYaml` 读出原文件中的 `routines`（并做安全正则/边界检查），传入 `serializeSeatYaml(updatedPrimary, existingRoutines)`。（优点：最小改动且与 `syncSeatYamlIfTracked` 保持一致；缺点：若直接导入时同时写 `routines.json` 等文件，仍建议统一所有 `seat.yaml` 写入口走同一个 helper。）
- 方案 B：统一全仓所有写入 `<dataDir>/advisors/<id>/seat.yaml` 的调用点强制经由单一原子 helper（自动保留原文件中的 `routines` 与受控扩展字段）。（优点：从结构上杜绝今后其他路由/工具再犯同样漏传；缺点：需核对 `importSeatPackage` 创建新席位 vs 更新已有席位两条路径的参数签名。）

## 修好定义
- 选用方案 A：`portability.ts` 更新主席位 `seat.yaml` 改用 `writeSeatYaml(dataDir, updatedPrimary)` 以保留已有声明式 `routines`；
- `tests/core/portability.spec.ts` 验证 `exportSeatPackage` + `importSeatPackage`（`autoConnectPrimary: true`）后主入口席位 `seat.yaml` 中 `routines` 完好保留。

## 落地结果

- 已将 `portability.ts` 中 `importSeatPackage` 自动回连主席时的写回改为复用 `writeSeatYaml(dataDir, updatedPrimary)`，完整保留主席 `seat.yaml` 内嵌 `routines`。经 `portability.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
