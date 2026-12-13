---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-641：`cabinet_calc` `checkPath` 向 `checkHardGuardSync` 传入 `'read'` 导致禁用原生 `read` 时离线计算器全面瘫痪

> 严重级别：P1（`d04bd41` 功能回归：合规配置 `calc: true` + `disableNativeTools: ['read']` 的保密席位无法读取任何工作台/授权文件）｜发现：2026-12-13（E2E 回归探针）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- 按 [`capabilities.ts`](../../../packages/dsh-smart-assistant/src/core/roster/capabilities.ts#L49-L50,L139-L162) 与 [`tool-catalog.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts#L543-L552)，`cabinet-sealed` 席位可合法配置 `capabilities.tools: { calc: true, disableNativeTools: ['read'] }`（禁止模型用原生 `read` 直接把全文读进上下文，仅允许用确定性沙箱 `cabinet_calc` 的 `readText`/`readCsv` 做汇总计算）。
- `d04bd41` 在 [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L285) 为 `runOfflineCalc` 传入：
  ```ts
  checkPath: canonical => checkHardGuardSync(guardCtx, 'read', { file_path: canonical })
  ```
- 运行 `probe-regressions-and-core-security.ts` 实测（针对 `calc: true, disableNativeTools: ['read']` 的 `finance` 席位调用 `runOfflineCalc('return readText("inbox/data.csv")', ...)`）：
  ```json
  {
    "ok": false,
    "error": "[拒绝原因] 席位 \"finance\" 已声明禁用工具 read（capabilities.tools.disableNativeTools）。 / [影响范围] 本次调用已被同步硬拒。 / [怎么改] 请改用本席允许的工具，或由主人在席位能力配置中解除该工具禁用。",
    "filesRead": []
  }
  ```

## 根因（读码确认）

- [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L285) 在 `cabinet_calc` 内部复用 `checkHardGuardSync` 时传入工具名 `'read'`，命中了 [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L274-L280) 的 `caps.denyNativeTools.includes(toolName)` 检查，从而把针对原生 `read` 工具的禁用错误地强加到了独立的宿主工具 `cabinet_calc` 上（而 `cabinet_calc` 自身的开关已在 [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L256) 由 `caps.calc` 独立控制）。

## 复现

1. 为任意 `cabinet-sealed`（或 `cabinet-general`）席位配置 `capabilities: { tools: { calc: true, disableNativeTools: ['read'] } }`。
2. 在 `<deskDir>/inbox/data.csv` 放置测试 CSV，调用 `cabinet_calc` 执行 `return readText("inbox/data.csv")` 或 `readCsv(...)`。
3. 观察返回 `ok: false`，报错 `"席位 ... 已声明禁用工具 read（capabilities.tools.disableNativeTools）"`（可用 `probe-regressions-and-core-security.ts` 直接复现）。

## 修复方案（候选，未选定）

- **方案 A**：向 `checkHardGuardSync` 传入 `'cabinet_calc'`（需先让 [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L210-L430) 确认路径提取支持 `file_path` 传入 `'cabinet_calc'` 且按内部数据读取语义过路径围栏，跳过针对 `'read'` 的 `denyNativeTools` 判断）。（代价：需同时保证 `cabinet_calc` 在 `guard.ts` 内的所有分支行为与读围栏严格一致，如 `cabinet_calc` 的 `isSubtreeTool`/`isWrite`/`isVerifyTool` 均为 false。）
- **方案 B**：在 `HardGuardContext` / `checkHardGuardSync` 增加可选选项 `{ ignoreToolDenyList?: boolean }`，或在 `calc.ts` `checkPath` 路径校验中对 `cabinet_calc` 单独运行路径密级围栏而不触发 `denyNativeTools.includes('read')`。（代价：接口略增 1 个可选标记，语义零歧义且不影响其它工具。）

## 修好定义
- 配置 `calc: true` + `disableNativeTools: ['read']` 的席位可通过 `cabinet_calc` 正常读取工作台/授权文件完成算术，同时 `checkPath` 仍对 `~/.ssh` / 凭据根与未授权目录同步硬拒，且原生 `read` 工具保持禁用；
- `tests/core/ifc-and-calc.spec.ts` 与 `tests/host/security-tool-matrix.spec.ts` 覆盖双侧断言（放行工作台算术 + 拦截凭据与原生 `read`）。

## 落地结果
- 已采取方案 B，在 [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts) `HardGuardContext` 增加 `ignoreToolDenyList?: boolean`（并在 `cabinet_calc` 的 `checkPath` 回调于 [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) 传入 `ignoreToolDenyList: true`），完整复用全部路径密级与凭据硬守卫且绝不松动 `disableNativeTools: ['read']`；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui` 与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
