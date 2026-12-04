---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-284：`runOfflineCalc` 先全量 `readFileSync` 入宿主堆再判字节上限，且凭证校验区分大小写、`verify-tool` 传 `dataDir` 越权

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（`cabinet_calc` 遇超大文件/命名管道直接卡死或打爆宿主内存；macOS 大小写变体 `.Credentials.json` 与 `internal` 席读 `shared/confidential/` 可绕过）｜发现：2026-12-04（源码深度审计（`packages/cabinet-core/src/ifc/calc.ts`、`verify-tool.ts`））｜状态：排查中

## 现象与现场证据

1. [calc.ts](../../../packages/cabinet-core/src/ifc/calc.ts#L531-L548) `readText` 先执行同步 `readFileSync(canonical, 'utf8')`，之后才判断 `Buffer.byteLength(...) > MAX_READ_BYTES`；且第 532/537 行未使用 `darwin`/`win32` 大小写折叠。
2. [verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L366) 构建 `cabinet_calc` 根路径时无条件加入 `host.dataDir`，令 `clearance: 'internal'` 的 `cabinet-sealed` 席位可通过 `readText('.../shared/confidential/...')` 读取机密区与他席 `MEMORY.md`。

## 根因（读码确认）

- 缺失前置 `statSync` 文件类型与体积守卫；`verify-tool.ts` 粗粒度放行整棵 `dataDir` 而未按席位 `preset`/`clearance` 裁剪。

## 复现

1. 在工作台放一个 >100 MB 文件并调用 `cabinet_calc('readText("big.csv").length')`，宿主线程先完整分配译码全文件再报错。
2. 用 `clearance: 'internal'` 的断网席调用 `cabinet_calc` 读取 `shared/confidential/` 下的文件，成功返回内容。

## 修复方案（候选，未选定）

- **方案 A**：在 `calc.ts` 的 `readText` 中先 `statSync` 验证 `isFile()` 且 `size <= MAX_READ_BYTES`（并强制按共享 `paths.ts` 规则折叠路径校验黑名单与 `controlPlane`）；在 `verify-tool.ts` 仅传 `deskDir`、席位 `authorizedDirs` 与受允许的非机密 `shared/` 子路径，绝不整颗传入 `host.dataDir`。
- **方案 B**：将 `readText` 的字节限额读取收归带上限的 `FileHandle.read` 循环并在宿主内对 `dataDir` 复用 `checkHardGuardSync`（代价：更稳妥地阻断软限后增长或跨权绕过）。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
