---
status: 已结
opened: 2026-12-05
closed: 2026-12-05
---

# 收口：12 维体检全绿整改与发布底座闭环

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — `pnpm check`（426 通过 + 1 缺 Key 自跳 + 17/17 门禁）、`probe:gates`（15/15）、`pack-parity`/`export-dist`/`release-smoke`/`install-parity`/`bootstrap-guards-smoke`、`cdp:journeys`（8/8）与 `walk:dirty` 全绿，零改 `vendor/dsh/`

## 外部结果三要素

- **触发**：L1 12 维只读体检在组 A/B/C 检出 8 项黄灯（2/3 分）与「发布就绪：有缺口」，用户授权自主推进整改直至复评全绿（36/36）。
- **用户得到**：`workspace:^` 发布防线与 `test:e2e`/`tests/composition/` 构建防呆、客户端可选服务卸载清理与 `< 2,700`（零 90% 预警）逻辑 TS 余裕、`cabinet-routes.ts` 单责路由拆分、`README`/`commands` `J1–J8` 与 `headless.patch.yml` Gate 8 同源校验、9 个 `bug-*.spec.ts` 归域收敛、以及完整的 `pnpm check` + `probe:gates` + `pack-parity` + `export-dist` + `release-smoke` + `cdp:journeys` 真绿实证。
- **完成条件**：所有切片达成且复跑全量门禁、测试与发布冒烟全绿（零 `.skip`、零 `vendor/dsh` 改动），12 维全部 3/3 绿灯。

## 验收标准

1. **包契约与开发内环**：`packages/dsh-smart-assistant/package.json` 声明 `prepublishOnly` 阻断裸 `npm publish` 放出 `workspace:`，Gate 06 机械校核（配 `v2-gates.test.mjs` 负例）；`test:e2e` 绑定 `pnpm build` 且 `checks/test/run.mjs` 命中 `tests/composition/` 时校验 `lib/` 不陈旧于 `src/`；`probes/diagnose/diagnose-probe.mjs` 支持 `--help` 并拒绝未知旗标。
2. **生命周期与上下文卫生**：`provideOptionalService` 返回清理函数并经 `scope.effect` 在卸载时清除 `optSvc`（配 `slot-runtime-integration.spec.ts` 测试）；`src/client/` 逻辑 TS 行数保持 `< 2,700`（距 Gate 7b 3,000 行上限留 `> 300` 行零预警余裕）；`src/host/cabinet-routes.ts` 按域拆分为 `src/host/routes/*.ts` 薄模块。
3. **单一事实源与资产代谢**：`packages/dsh-smart-assistant/README.md` 与 `docs/reference/commands.md` 同步为 `8 条冻结旅程（J1–J8）`；`checks/gates/composition.mjs`（Gate 08）校核 `headless.patch.yml` 与 `cordis.patch.yml` `cabinet-general` 三核心段一致（配负例）；9 个 `bug-*.spec.ts` 合并入所属域测试套件并清零零散文件；`checks/release/README.md` 标明各脚本档位归属。
4. **全量运行实证**：`pnpm check`、`pnpm probe:gates`、`pnpm pack-parity`、`pnpm export-dist`、`pnpm release-smoke`、`pnpm install-parity` 与（若 Chrome 在位）`pnpm cdp:journeys` / `pnpm walk:dirty` 全部真实跑绿，`vendor/dsh/` 严格只读洁净。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | 建收口卡与台账，核对 ADR 与不适用/否决边界 | 已完成 | `_backlog/issues/261205-twelve-dim-health-remediation.md` |
| S2 | 包契约 `prepublishOnly`、`test:e2e`/composition 防呆与 `diagnose-probe` 参数守卫 | 已完成 | `packages/dsh-smart-assistant/package.json` `prepublishOnly` 实测拦截 18 个 `workspace:` peer；`checks/gates/vendor-release.mjs` + `tests/checks/v2-gates.test.mjs`；`checks/test/run.mjs` 命中 `tests/composition/` 校验 `lib/` 新鲜度；`probes/diagnose/diagnose-probe.mjs --help` exit 0 |
| S3 | 客户端 `provideOptionalService` 卸载清理、逻辑行数压降与 `cabinet-routes.ts` 拆分 | 已完成 | `runtime.ts`/`index.ts` `scope.effect` 清理 + `slot-runtime-integration.spec.ts`；`reader-tab.ts` 复用 `injectSlots`（`clientBudgetNotice` 返回 `null`，`< 2,700 / 3,000` LOC）；`cabinet-routes.ts` 拆为 `src/host/routes/{shared,deliverable-routes,state-and-seat,brain-routes,workflow-routes}.ts` |
| S4 | 文档 `J1–J8` 同步、Gate 08 `headless.patch.yml` 校核、`bug-*.spec.ts` 归域合并与 `checks/release` 分档 | 已完成 | `packages/dsh-smart-assistant/README.md` 与 `docs/reference/commands.md` 同步 `J1–J8`；`checks/gates/composition.mjs` + `v2-gates.test.mjs` 负例；8 个 `tests/core/bug-*.spec.ts` 合并入域套件、`bug-157`→`inbox-watcher.spec.ts`、`bug-176` `.e2e.ts`→`calc-unhandled-rejection.e2e.ts`；`checks/release/README.md` 标明分层 |
| S5 | 全量 `pnpm check` / `probe:gates` / `pack-parity` / `export-dist` / `release-smoke` / CDP 验证与归档 | 已完成 | `pnpm check`（52 non-live 文件 426 用例全过、`live` 缺 Key 自跳 1、17 门禁全绿）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`、`pnpm export-dist`、`pnpm release-smoke`、`pnpm install-parity`、`pnpm bootstrap-guards-smoke`、`pnpm cdp:journeys`（8/8，顺修水合前过早关弹窗竞态）与 `pnpm walk:dirty` 全绿，`vendor/dsh/` 洁净 |

## 方案与取舍

- **历史 ADR 与否决边界核对**：已查 `docs/policy.md`（冻结脱离运行时行为的纯文档元门禁 → Gate 06 `prepublishOnly` 与 Gate 08 `headless.patch.yml` 均直接防堵真实运行/发包断链，并配 `v2-gates.test.mjs` 负例红测）、`notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md`（不放宽 Gate 7b 3,000 行上限，靠去重/抽公共助手留足余裕；拆分宿主单体）、`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`（不引入覆盖率 KPI 或 VLM 门禁）。
- **去向说明**：本卡属既有架构原则下的防御补齐、重构拆分与实证跑通，未新增架构范式或推翻现有决定，按 `notes/AGENTS.md` 默认 `去向：none`。
