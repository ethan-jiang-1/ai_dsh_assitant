---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-634：伴生 DeliverableVerifier 抛错直接打崩整个 verify_deliverable 工具并丢失内置核验结果

> 严重级别：P1（任意伴生包验证插件异常导致内建算术/引用核验全盘失败与无回执）｜发现：2026-12-13（Phase 2 `createRealCabinetHarness` + `registerDeliverableVerifier` 复现）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 注册一个模拟抛错的伴生 `DeliverableVerifier`（`verify()` 抛出 `Error('COMPANION_VERIFIER_BOOM')`），对合法可核验的交付件（内置算术 100+50=150 通过）调用 `verify_deliverable`：
- 结果工具整体返回 `isError: true`，完全吞掉内置核验结果，也未能落盘核验回执 `receipt`：

```json
{
  "h15a_crashIsError": true,
  "h15a_crashText": "Error: COMPANION_VERIFIER_BOOM"
}
```

## 根因（读码确认）
[verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L500-L510) 在 `verify_deliverable.execute` 中按优先级遍历 `host.listDeliverableVerifiers()` 并直接裸 `await verifier.verify(vCtx)` 与 `verifier.match(vCtx)`：
- 循环内没有任何单验证器 `try/catch`（也没有超时保护）。只要任一第三方伴生 `DeliverableVerifier` 的 `match` 或 `verify` 抛异常，整个 `verify_deliverable` 调用即中断抛错——即使内置 `cabinet:builtin-deliverable` 已经跑完，结果、审计 trace 与回执持久化（L517–L540）也会一并丢失。

## 复现
1. 调用 `host.registerDeliverableVerifier({ id: 'companion:bad', description: '...', verify: async () => { throw new Error('COMPANION_VERIFIER_BOOM') } })`。
2. 对任意符合格式且含有效计算式的交付件调用 `verify_deliverable`。
3. 观察工具直接返回 `Error: COMPANION_VERIFIER_BOOM` 且 `ok`/内置核验结论全部缺失。

## 修复方案（候选，未选定）
- 方案 A：在 `verify-tool.ts` 遍历每个伴生验证器时用 `try/catch` 隔离开（builtin 仍按 fail-loud 逻辑执行，伴生 verifier 抛错则打 warn 日志并记录一条带 `verifier.id` 归因的 `warnings` 或可配置的失败 `issues` 项，不阻断内置核验输出与 trace）。（优点：故障域隔离明确、内置回执不受伴生异常拖累；缺点：需要决定伴生验证器崩溃时默认算 `issue` fail-closed 还是仅 `warning`。）
- 方案 B：在方案 A 的基础上区分「安全门禁类 verifier 异常一律计入 `issues`（fail-closed）但保留 builtin 报告与日志」，并加合理异步超时（例如 5s）防止伴生验证器挂死拖垮主工具链。（优点：既有隔离又防止故障放水或假卡死；缺点：稍微增加配置项或默认超时常量。）

## 修好定义
- 选用方案 B：`verify-tool.ts` 对每个伴生 `DeliverableVerifier` 的 `match` / `verify` 包裹独立 `try/catch` + 5s 超时（`finally` 释放定时器），异常/超时按 fail-closed 记入 `issues` 并完整保留内置核验结果、`summary` 与审计 trace；
- `tests/host/companion-and-mcp-containment.spec.ts` 覆盖伴生验证器抛错与超时场景。

## 落地结果

- 按选定孤立容错口径：在 `verify-tool.ts` 对非内置 `DeliverableVerifier`（`match` 与 `verify`）加独立 `try/catch` + 5s 超时（`finally` 清定时器），异常或超时转记阻塞性 `issues` 并阻塞绿标收据，保留内置及兄弟核验结果与 trace。经 `ifc-taint-hardening.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
