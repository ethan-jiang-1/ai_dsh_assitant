---
status: 已结
opened: 2026-12-24
---

# 收口：Flaky 硬防线补齐、CI 浏览器 E2E 失败证据包与 Eval 元数据

> 立卡：2026-12-24 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent ｜ 可关闭：是

**问题与期望结果：** 对照外部简报 `flaky-and-ci-cost.md` 复核今日已落的三组改动（`b9a350d` / `0af5b68` / `f4d029b`）后，确认仍存在四类具体缺口：① CI 只上传 Vitest 失败报告，未上传 `cdp:journeys` / `walk:dirty` 失败现场，且 `webui-frozen-journeys.ts` 未落盘失败截图与请求轨迹；② `checks/test/run.ts` 在 worker 崩退无 JSON 报告时未落崩溃诊断文件，`summarizeRepeatOutcomes` 漏记 `missing` 轮次，且缺少 opt-in `--shuffle`；③ `vitest.config.ts` 未开启同文件内 `restoreMocks` / `unstubGlobals` / `unstubEnvs` 与假定时器兜底复位，仍有裸改 `globalThis.fetch` 与固定 `setTimeout` 竞态热点；④ `vendor-artifact-cache.test.ts` 的派生扫描仅覆盖 `lib/`，`test-asset-ladder` 缺少防 AI flaky 传染与无序集合断言纪律，`checks/eval/run.ts` 报告缺少真实 `HEAD` SHA 与 `graderConfig`。补齐后在不引入重型机制的前提下闭环上述缝隙。
**当前情况：** S1–S3 全部落盘，定向 `--shuffle`（顺带捕获并修复 `action-board-and-native-ux.spec.ts` `afterEach` 漏调 `clearCabinetToast()` 的跨用例残留）、`pnpm eval -- --audit-only`、`pnpm cdp:journeys`（12/12）与单 worker 全量 `pnpm check`（202/202 文件、1499/1499 用例、verify 17/17）全绿，`vendor/dsh/` 保持只读洁净。
**未决问题：** 无。
**下一步：** 已关单归档至 `_backlog/_archive/settled_issues/`。

## 外部结果三要素

- **触发**：用户要求按 `flaky-and-ci-cost.md` 评审结论把值得补的项补齐入仓。
- **用户得到**：CI 失败时可下载浏览器 E2E 现场（含截图、请求轨迹与落盘状态）及 worker 崩溃报告；Vitest 同文件自动清理 mock/global/env/timer 并提供 `--shuffle` 诊断；派生缓存守卫覆盖全部构建产物；Eval 报告带完整 `graderConfig` 与真实 `HEAD`。
- **完成条件**：S1–S3 全部落盘，`pnpm check` 与 `pnpm cdp:journeys` 绿灯，`vendor/dsh/` 保持只读洁净，本卡归档至 `_backlog/_archive/settled_issues/`。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `docs/testing.md`、`notes/rejected/testing/`（重型 eval / 覆盖率 KPI / CI retry / VLM PR 门；拆分探针表车道）及 `_backlog/triggers.md`。本次维持全层 `retry = 0`、拒绝引入 `@quarantine` 隔离区、ML 智能选测（PTS）、`DeFlaker` 覆盖率免重跑与 Testcontainers 约束，均不触碰已否决禁区。
- 硬边界：未改 `vendor/dsh/`，未改 `packages/dsh-smart-assistant/src/`，未改 `checks/test/asset-discipline.baseline.json` 所锚定的既有 `it('BUG-...')` 标题。

## 验收标准

1. `probes/cdp/webui-frozen-journeys.ts` 失败时（throw 与非 throw 两路）向 `probeHome/failure-evidence/` 写出 `diagnostics.json` 及可用时的 `failure-screenshot.png`；`.github/workflows/ci.yml` 在 `if: failure()` 下上传 `runtime/e2e/runs/` 与 `runtime/tmp/cdp/ux-walk-dirty-out/`（`cdp-failure-evidence`）。
2. `checks/test/run.ts` 支持 opt-in `--shuffle`（默认输出不变），无 JSON 报告崩退时落盘 `worker-crash-attempt-N.json`，`summarizeRepeatOutcomes` 正确计入 `missingAttempts` 并将 `(missing, passed)` 归入 `flaky`、`(missing, failed)` 归入 `alwaysFailed`。
3. `tests/checks/vendor-artifact-cache.test.ts` 的派生扫描覆盖 `stage: 'all'` 下全部构建产物（`lib/`、`prebuild`、`web-dist`）并配负控。
4. `vitest.config.ts` 开启 `restoreMocks` / `unstubGlobals` / `unstubEnvs`，`checks/test/preload.ts` `afterEach` 复位 `vi.useRealTimers()`；裸 `globalThis.fetch =` 收口到 `vi.stubGlobal('fetch', ...)`；目标文件中的固定 `setTimeout` 竞态改为显式门控 / `waitFor` 并妥善 `finally` 还原 spy。
5. `.agents/skills/test-asset-ladder/SKILL.md` 补防 flaky 传染与无序集合断言纪律；`checks/eval/` 报告与 `--audit-only` 输出含 `graderConfig`（含真实 `runtimeHeadSha`）；`docs/testing.md` 与 `docs/reference/commands.md` 同步。
6. 定向 `--shuffle`、`pnpm check`、`pnpm cdp:journeys` 全绿，`git -C vendor/dsh status --porcelain` 为空。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | CI 浏览器失败证据包 + `webui-frozen-journeys` 截图/请求落盘 + `checks/test/run.ts` 崩溃报告/`missingAttempts`/`--shuffle` + 派生缓存守卫扩展 | 已落 | `ci-trigger-surfaces.test.ts`、`frozen-journeys-core.test.ts`、`vendor-artifact-cache.test.ts`（首轮抓到非构建导出文件，收窄到 `lib/` + `prebuild` + `web-dist` 后绿）、`test-runner.test.ts` 59/59 绿；`pnpm cdp:journeys` 12/12 绿（`consoleProblems=0, exceptions=0, failedRequests=0, approvalAsks=0`） |
| S2 | `vitest.config.ts` 文件内隔离 + `preload.ts` timer 复位 + `globalThis.fetch` 收口 + 剩余固定等待热点清理 | 已落 | `test-runner.test.ts` 含同文件 mock/global/env/timer 泄漏隔离真实子进程测试；`--shuffle` 实跑抓到 `action-board-and-native-ux.spec.ts` `afterEach` 漏调 `clearCabinetToast()` 残留，补上后 30/30 绿；`VITEST_MAX_WORKERS=1 pnpm check` 202/202 文件、1499/1499 用例全绿（注：前次 2-worker 在本机 load average ~40 下两处 host 文件超时，单跑 `v6-slice2-growth-coordinator.spec.ts` + `matter-revision-continuity.spec.ts` 18/18 绿） |
| S3 | `test-asset-ladder` 防传染规则 + `checks/eval` `graderConfig`/真实 `HEAD` + 文档同步 | 已落 | `pnpm eval -- --audit-only` 输出 `ok: true` 与完整 `graderConfig`（`runtimeHeadSha: 8e969a38676ccc8f10aa00de3df8164cece317d1`、`temperature: provider-default`、`seed: 20261214`、`epochs.min: 3`）；`eval-harness.test.ts` 17/17 绿；`verify` 17/17 绿 |
