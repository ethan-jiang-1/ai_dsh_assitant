---
status: 已结
opened: 2026-12-05
closed: 2026-12-05
---

# 收口：评审发现的机制柔韧性、DSH 原生契约利用与测试策略补强

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — `pnpm check`、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）全绿，零改 `vendor/dsh/`

## 外部结果三要素

- **触发**：`a760b99` 提交后双轴 `code-review` 检出多项机制刚性（`JSON.stringify` 键序敏感、`prepublishOnly` 漏检 `optionalDependencies`、`diagnose-probe` 手工解析参数、弹窗固定 `300ms` 竞态）与测试策略盲区（`slot-runtime-integration` 未实证构建版 `lib/client/index.js` 在 `handle.dispose()` / provider 卸载时的真实 `scope.effect` 清理；`checks/test/run.mjs` 漏检 `lib/roster.js` / `lib/client/index.js` 与 `slot-runtime-integration.spec.ts`）。
- **用户得到**：真正经 Cordis `SlotTestRuntime` + `lib/client/index.js` 验证的可选服务卸载清理与重入恢复、覆盖全产物/配置/跨文件依赖的测试构建新鲜度校验、YAML 键序无关且支持 `insert` / group 树的 Gate 08 同源校验、`prepublishOnly` 三段依赖检查、`node:util` `parseArgs` 弹性命令行解析、无竞态 CDP 弹窗关闭以及宿主路由统一异常处理。
- **完成条件**：所有切片达成，新增/强化负例红测到位，`pnpm check`、`pnpm probe:gates` 与 `pnpm cdp:journeys` 实跑全绿，零碰 `vendor/dsh/`。

## 验收标准

1. **测试真实性与产物新鲜度**：[`tests/client/slot-runtime-integration.spec.ts`](../../tests/client/slot-runtime-integration.spec.ts) 在真实构建产物 `lib/client/index.js` 上经 Cordis provider 卸载与 `handle.dispose()` → remount 实证 `scope.effect` 确已释放 `optSvc`；[`checks/test/run.mjs`](../../checks/test/run.mjs) 对所有消费 `lib/` 的测试校验全部必需产物（`index.js`/`index.d.ts`/`roster.js`/`roster.d.ts`/`client/index.js`）及 `src`/`package.json`/`tsdown*.config.ts` 新鲜度，并配 [`tests/checks/test-runner.test.mjs`](../../tests/checks/test-runner.test.mjs) 负例；[`docs/testing.md`](../../docs/testing.md) 与临时目录规则同步对齐。
2. **机制柔韧性与 DSH 原生能力**：[`packages/dsh-smart-assistant/src/client/chrome/runtime.ts`](../../packages/dsh-smart-assistant/src/client/chrome/runtime.ts) 支持多提供者覆盖栈按释放顺序回退恢复；[`packages/dsh-smart-assistant/package.json`](../../packages/dsh-smart-assistant/package.json) `prepublishOnly` 覆盖 `dependencies`/`peerDependencies`/`optionalDependencies`；[`checks/gates/composition.mjs`](../../checks/gates/composition.mjs) Gate 08 使用规范化键序无关比对、递归扫描 `insert`/`plugins` 树且禁双缺失静默放行，并同步 [`docs/policy.md`](../../docs/policy.md)；[`probes/diagnose/diagnose-probe.mjs`](../../probes/diagnose/diagnose-probe.mjs) 采用 Node 原生 `parseArgs`；[`probes/cdp/webui-frozen-journeys.mjs`](../../probes/cdp/webui-frozen-journeys.mjs) 以有界轮询消除预览弹窗竞态；[`packages/dsh-smart-assistant/src/host/routes/`](../../packages/dsh-smart-assistant/src/host/routes/shared.ts) 统一 `routeErrorResponse` 并包住 `handleInbox`。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | 立卡与历史 ADR / 边界核对 | 已完成 | `_backlog/issues/261205-post-review-hardening.md` |
| S2 | 补强 Gate 06/08、`checks/test/run.mjs` 新鲜度、`docs/`、`diagnose-probe`（`parseArgs`）与 CDP 弹窗轮询 | 已完成 | `packages/dsh-smart-assistant/package.json` `prepublishOnly` 三段检查 + Gate 06；`checks/gates/composition.mjs` `canonicalEqual` + `collectCordisRows` + 非空校验；`checks/test/run.mjs` `builtPackageStalenessProblems`；`docs/policy.md` & `docs/testing.md`；`diagnose-probe.mjs` `parseArgs`；`webui-frozen-journeys.mjs` 1.8s 弹窗轮询 |
| S3 | 客户端 `provideOptionalService` 栈式清理、去冗余守卫、`routes/shared.ts` `routeErrorResponse` 与 `handleInbox` 异常防护 | 已完成 | `runtime.ts` token 栈式注册恢复；`reader-tab.ts` 去冗余判断；`shared.ts` `routeErrorResponse` + `workflow-routes.ts` `handleInbox` try/catch 与 3 个路由文件收敛 |
| S4 | 真实 `lib/client/index.js` + `SlotTestRuntime` 清理证明、runner 陈旧负例、Gate 08 键序/递归测试，全量验证与归档 | 已完成 | `slot-runtime-integration.spec.ts` 实证 `handle.dispose()` + `uqFiber1.dispose()` 后 `lib/client/index.js` 退回「前往专项作答 →」且动态再注 `uqFiber2` 即时接通；`cabinet-ui-slots.spec.ts`、`v2-gates.test.mjs`、`test-runner.test.mjs` 补齐测试；`pnpm check`、`probe:gates`（15/15）、`cdp:journeys`（8/8）全绿 |

## 方案与取舍

- **历史 ADR 与否决边界核对**：遵循 `docs/testing.md`（复用 `@deepseek-ai/dsh-client-test-runtime` 原生 `SlotTestRuntime` 与真实 `Context` 证明运行时行为，拒绝另造第二套模拟框架）、`notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md`（保持薄客户端 `< 2,700` 零预警余裕与宿主路由低耦合）。
- **去向说明**：属评审发现的边界补强与原生规范化收敛，未变更既有架构契约，按 `notes/AGENTS.md` 默认 `去向：none`。
