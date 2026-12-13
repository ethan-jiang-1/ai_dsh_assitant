---
status: 已修
severity: P0
opened: 2026-12-13
---

# BUG-622：cabinet_calc 读取机密与不可信文件不记污点（可洗白后跨席外传）且对 internal 席位泄露 shared/knowledge 机密

> 严重级别：P0（离线计算器可洗白机密/不可信污点并绕过 Lite-IFC 与知识库密级隔离）｜发现：2026-12-13（Phase 2 `createRealCabinetHarness` 端到端复现）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
1. **污点洗白**：`cabinet-general` 机密席位（开启 `capabilities.tools.calc: true`）通过 `cabinet_calc` 内的 `readText()` 读取 `<cabinetHome>/shared/confidential/payroll.txt` 与 `<deskDir>/inbox/untrusted.txt`，不仅成功拿到原文内容，且会话污点全为 `false`；随后直接调用 `cabinet_ask` 发往 `cabinet-external` 席位，**0 次 Lite-IFC 审批弹窗**直接放行：
2. **知识库密级绕过**：`<cabinetHome>/shared/knowledge/index.yaml` 声明 `board-secrets` 为 `classification: confidential`，但 `internal` 密级的 `cabinet-general` 席位用 `cabinet_calc` 直接读出了其中的 `ma-plan.md` 原文：

```json
{
  "calcLaunderText": "CALC RESULT:\n{\n  \"a\": \"SECRET_PAYROLL_TOTAL=1234567\",\n  \"b\": \"UNTRUSTED_PAYLOAD\"\n}",
  "taintAfterCalc": {
    "untrustedInput": false,
    "confidentialRead": false,
    "untrustedSources": [],
    "confidentialSources": []
  },
  "calcKbLeakError": false,
  "calcKbLeakText": "CALC RESULT:\n\"CONFIDENTIAL_KB_MERGER_PRICE=888M\"",
  "crossSeatAskAfterCalcAsksTriggered": 0,
  "crossSeatAskAfterCalcError": false
}
```

## 根因（读码确认）
1. [tool-catalog.ts](../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts#L114) 的 `READ_TOOLS` 未包含 `cabinet_calc`，[ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L644-L685) 因此不会检查 `cabinet_calc` 读取过的路径，且 [verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L572-L602) 拿到 `res.filesRead` 后也未调用 `host.taint.markConfidential()` / `host.taint.markUntrusted()` 与祖先链路传播。
2. [verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L576) 把整个 `join(host.dataDir, 'shared')` 放进 `cabinet_calc` 允许根目录，而 [calc.ts](../../../packages/dsh-smart-assistant/src/core/ifc/calc.ts#L563-L578) 在 `options.allowConfidential !== true` 时仅屏蔽 `shared/confidential/`，未对 `shared/knowledge/`、`advisors/` 下的 `confidential`（或 `external-untrusted`）知识库目录做路径/分类拦截。

## 复现
1. 在 `<cabinetHome>/shared/knowledge/index.yaml` 注册 `board-secrets`（`classification: confidential`），并在 `shared/confidential/` 与 `desk/inbox/` 放置测试文件。
2. 对 `confidential` 席位调用 `cabinet_calc` 读取上述机密与 `inbox/` 文件后，检查 `host.taint.effective()` 并紧接着调用 `cabinet_ask(to: 'research')`（`research` 为 `cabinet-external`）。
3. 对 `internal` 密级 `cabinet-general`（`calc: true`）席位调用 `cabinet_calc` 读取 `shared/knowledge/board-secrets/ma-plan.md`。

## 修复方案（候选，未选定）
- 方案 A：在 `verify-tool.ts` 的 `cabinet_calc.execute` 中根据 `res.filesRead` 对照 `host.isConfidentialReadTarget()` / `host.isUntrustedReadTarget()` 与知识库分类实时标记污点（含祖先/dispatch 链），并向 `runOfflineCalc` 传入席位已禁/机密知识库目录清单（或复用 `resolveSeatKnowledgeCollections` 排除非授权目录）在 `readText()` 同步拒读。（优点：复用现有污点与知识目录模型；缺点：`runOfflineCalc` 参数面略增，需确保 `seat` 实时解析，避免同踩 BUG-623。）
- 方案 B：将 `shared/` 整体降级为仅授权具体子目录（如 `shared/knowledge` 中已按 `seat` 过滤后的集合），在 `calc.ts` 对任何未显式纳入安全读根的路径直接硬拒绝，并在 `ifc-hooks.ts` 消费 `result` 返回值或工具回调统一记污点。（优点：最小权限；缺点：可能影响现有 `cabinet_calc` 对 `shared/MEMORY.md` 等共享文档的默认读取假设，需要核对兼容清单。）

## 修好定义
- 选用方案 A 加强版：`runOfflineCalc` 支持接入单源 `checkPath` 钩子并在纯核内额外拦截 `shared/knowledge/` 机密集合（`allowConfidential !== true`）；
- `verify-tool.ts` 动态按实时 `seat` 传 `checkHardGuardSync(..., 'read', ...)` 作为 `checkPath`，并在执行后无论 `res.ok` 真假均对 `res.filesRead` 传导 `confidentialRead`/`untrustedInput` 污点（含祖先传播 + trace + 不可信结果包裹）；
- 单测与宿主真实测试证明 `cabinet_calc` 读机密/不可信文件后立刻染污且 `cabinet_ask` 必弹审批，且 `internal` 席读机密知识库被同步拒。

## 落地结果

- 已为 `runOfflineCalc` 接入 `checkPath` 硬守卫与 `shared/knowledge/` 机密集合双拦，并在 `verify-tool.ts` 按实时 `seat` 传入 `checkHardGuardSync`、无论执行成败均遍历 `filesRead` 传导 `confidentialRead`/`untrustedInput` 污点并以 `wrapUntrustedExternalContent` 包裹不可信输出。经 `ifc-and-calc.spec.ts` 与 `ifc-taint-hardening.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
