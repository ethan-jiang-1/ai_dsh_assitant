---
status: 已结
opened: 2026-12-07
---

# 收口卡：落地 DSH 0.2.2 最顺手 4 件原生测试、探针与侦测能力

> 立卡：2026-12-07 ｜ 结案：2026-12-07 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 4 切片全量落地并通过 `pnpm check`、`pnpm probe:gates`、`pnpm cdp:journeys` 与 `pnpm walk:dirty`，`vendor/dsh` 绝对零改动 ｜ 可关闭：是 ｜ 授权来源：用户本轮明确指令「立卡开工」

## 外部结果三要素

- **触发**：升级 `vendor/dsh` 至 `dsh-v0.2.2-rc.5` 后，跨 0.2.1→0.2.2 全历史逃逸复盘（`BUG-095..463`，详见 [261207-historical-escape-to-dsh022-landing-blueprint.md](../research/261207-dsh-022-testing-observability-tooling/261207-historical-escape-to-dsh022-landing-blueprint.md)）定位了四大反复逃逸家族与两处现役观测盲洞（`dev-tab-diag` 漏 `ctx.logger.buffer` 早启日志、CDP 漏 `warning` 静默降级）。
- **用户/维护者得到**：
  1. `tools/dev/` 与 `probes/` 开箱即用的 5 处零依赖活态侦测直连（`POST /api/pluginInventory/list` 真实 Fiber 与预设状态、`<DSH_HOME>/logs/startup-*.log` 启动崩盘还原、`ctx.logger.buffer` 启动窗回放、`debug.overlay.yml` 挂 `client-ui-stats`、`diagnose-core` 识别 `repeat-tool-reminder` 死循环信号）；
  2. `probes/cdp/` 反假绿与真实边界升级（`watchConsole` 4 模式警告绊线 + reload 精准豁免、`ringCutBy` 第 9 项键盘焦点环裁切几何不变量、零依赖 `prefix-proxy.mjs` `/dsh/` 子路径反代验证 + 固定推进时钟）；
  3. `tests/client/assembled-web-boot.spec.ts`：基于 `AppWebEntry` + `orderByModuleGraph` + `RemoteMock` 的产物态全客户端真壳组装测试（66 份上游 built `client.js` + 本仓 `lib/client/index.js`，~2s 跑完，`web boot: warning === []` + `assertNoUnmatched()`）；
  4. `tests/host/`、`tests/composition/` 与现有 `checks/gates/` 轻量防漂移加固（`RealCabinetHarness` 可选挂载 `dsh-base` 3 护栏 + `dsh-llm-mock-server` 多席混沌与中途 `agent.cancel`、`scenario-transcript` 反 `UNKNOWN_TOOL` 投毒守卫、`generateConfigSchema` 无副作用 Schema 投影自检、以及并入 Gate 2/8 的 `SlotMap` 存在性与前端文档相对路径 2 条 TS AST 守卫）。
- **完成条件**：4 个切片全绿，`pnpm check`（`typecheck && test && verify`）、`pnpm probe:gates`、`pnpm cdp:journeys`、`pnpm walk:dirty` 实跑通过，同步更新 `docs/testing.md` / `docs/policy.md` 现态描述，且 `vendor/dsh` 保持绝对零改动。

## 已知与未决

- **历史 ADR 与否决边界核对**：已查 [`docs/testing.md`](../../../docs/testing.md) §五–§八、[`docs/policy.md`](../../../docs/policy.md) 与 [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)。严守不引入 Playwright、不加 per-file 100% 覆盖率硬门、全层禁 retry、不接入 OTel 外发遥测、不增门禁编号（新 AST 规则并入既有 Gate 2 / Gate 8 并配负控红测）、不把实验包放进核心 `cordis.patch.yml`。
- **研究依据**：[`_backlog/research/261207-dsh-022-testing-observability-tooling/261207-historical-escape-to-dsh022-landing-blueprint.md`](../research/261207-dsh-022-testing-observability-tooling/261207-historical-escape-to-dsh022-landing-blueprint.md)（含零摩擦实证）。

## 验收标准

1. **切片 1（活态侦测与早启日志止血）**：
   - `tools/dev/dev-tab-diag/index.js` 与 `packages/dsh-smart-assistant/src/host/observability.ts` 回放 `ctx.logger.buffer` 且有单测证红→证绿；
   - `tools/dev/dev-probe-core.mjs` 读取 `<DSH_HOME>/logs/startup-*.log`（脱敏）并调用 `POST /api/pluginInventory/list` 解析 Fiber 与预设健康度，配 `tests/checks/dev-tab-probe.test.mjs` 回归；
   - `probes/cdp/webui-preflight.mjs` 校验 `pluginInventory/list` 真实 Fiber `phase === 'active'`（且配负控测试）；
   - `tools/dev/overlays/debug.overlay.yml` 挂 `@deepseek-ai/dsh-experimental-client-ui-stats`；
   - `probes/diagnose/diagnose-core.mjs` 识别 `repeat-tool-reminder` 并计入异味，配 `tests/host/session-diagnose.spec.ts` 单测。
2. **切片 2（CDP 反假绿、焦点环裁切与子路径反代）**：
   - `probes/cdp/frozen-journeys-core.mjs` 与 `probes/cdp/webui-ux-walk.mjs` 监听 `warning` 拦截 4 类静默退化文案，并支持 `Page.reload()` 精准豁免 `connection lost`（配 `tests/checks/frozen-journeys-core.test.mjs` 负控）；
   - `probes/cdp/geometry-invariants.mjs` 增加 `ringCutBy` 键盘焦点环裁切不变量（配 `tests/checks/geometry-invariants.test.mjs` 正反单测）；
   - 新增 `probes/cdp/prefix-proxy.mjs`（零外部包）并在 `tests/checks/` 验证 `/dsh/` 路径改写、`Set-Cookie` `Path` 重写与 WS 透传，并在 CDP 旅程实测子路径与固定推进时钟。
3. **切片 3（产物态全客户端真壳组装）**：
   - `tests/client/helpers/assembled-web-boot.ts` + `tests/client/assembled-web-boot.spec.ts` 在 `happy-dom` 用真实构建产物 `lib/client/index.js` + 上游 `dsh-base`/`dsh-web-app` built `lib/client.js` + `AppWebEntry` + `RemoteMock` 跑通真壳激活、0 `web boot: warning`、`assertNoUnmatched()`、真实槽位/遮蔽/WS 断流重连验证。
4. **切片 4（宿主 3 护栏/混沌 + 防金样投毒 + Schema 投影 + 2 条 AST 守卫）**：
   - `RealCabinetHarness` 支持挂载 `dsh-base` 3 护栏（`session-checkpoint-policy` / `tool-call-timeout-policy` / `repeat-tool-reminder`），`tests/host/` 补齐 `dsh-llm-mock-server` 多席线级混沌（`partial_disconnect` / `malformed_event` / seeded `random`）与工具中途 `agent.cancel` 收敛测试；
   - `tests/host/scenario-transcript.spec.ts` 机械拒收 `UNKNOWN_TOOL` 进金样；
   - `tests/composition/v2-bundle.spec.ts` 新增 `generateConfigSchema`（`--dump-config-schema`）无副作用投影测试；
   - Gate 2 / Gate 8 并入 `SlotMap` 目标键核验与 `src/client/` 文档相对路径 2 条 TS AST 守卫，配 `tests/checks/v2-gates.test.mjs` 负控红测。
5. **总验收**：`pnpm check`、`pnpm probe:gates`、`pnpm cdp:journeys`、`pnpm walk:dirty` 全部实跑通过，`vendor/dsh` 零改动。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| Slice 1 | 活态侦测 5 处直连（`logger.buffer`、`startup-*.log`、`pluginInventory/list`、`client-ui-stats`、`repeat-tool-reminder`） | 已落地 | `tools/dev/dev-tab-diag/index.js`、`packages/dsh-smart-assistant/src/host/observability.ts`、`tools/dev/dev-probe-core.mjs`、`probes/cdp/{preflight-core,webui-preflight}.mjs`、`tools/dev/overlays/debug.overlay.yml`、`probes/diagnose/diagnose-core.mjs`；实跑 `dev-tab-probe` / `preflight-core` / `observability` / `session-diagnose` 及实机 `webui-preflight`（真打通 `POST /api/pluginInventory/list` plain-object `args: {}` + 作用域 `entryId`）全绿 |
| Slice 2 | CDP 增强（`watchConsole` 4 模式警告绊线、`ringCutBy` 焦点裁切、`prefix-proxy.mjs` + 固定推进时钟） | 已落地 | `probes/cdp/{frozen-journeys-core,webui-frozen-journeys,geometry-invariants,prefix-proxy}.mjs`；`frozen-journeys-core.test.mjs` + `geometry-invariants.test.mjs` 单测全绿，`pnpm cdp:journeys`（11/11，`consoleProblems=0, exceptions=0`）+ `pnpm walk:dirty`（5 视口 × 9 项几何全绿） |
| Slice 3 | 产物态全客户端真壳组装（`tests/client/assembled-web-boot.{ts,spec.ts}`） | 已落地 | `tests/client/helpers/assembled-web-boot.ts` + `tests/client/assembled-web-boot.spec.ts`：加载 66 份上游 built `client.js` + `lib/client/index.js` 跑通 `AppWebEntry` + `RemoteMock.assertNoUnmatched()`，`web boot: warning === []`，真 `zh-CN` 设置面板遮蔽 `developer-tools`（`BUG-454`）与流断恢复全绿 |
| Slice 4 | 宿主 3 护栏 + 多席线级混沌/中途取消 + `UNKNOWN_TOOL` 反投毒 + `--dump-config-schema` + 2 条 AST 守卫 + 现态文档同步 | 已落地 | `real-cabinet-harness.ts` + `real-loop-replay-and-chaos.spec.ts`（`partial_disconnect`/`partial_eof`/`malformed_event`/seeded `random` + `dsh-base` 3 护栏 + `agent.cancel`）、`scenario-transcript.{ts,spec.ts}`（`assertNoUnknownToolInTranscript` + 负控）、`v2-bundle.spec.ts`（`createConfigProjector` 无 `apply()` JSON Schema 2020-12 投影）、Gate 2 AST 文档相对路径守卫 + Gate 8c AST `SlotMap` 存在性守卫（`v2-gates.test.mjs` 29/29 负控红测），同步 `docs/testing.md` 与 `docs/policy.md`；`pnpm check`（66 文件 / 532 用例 + 17/17 门禁）与 `pnpm probe:gates`（18/18）全绿 |

## 仍未取

- 无；全部 4 切片与验证命令已实跑通过，本卡与研究专题按用户指令同步归档。
