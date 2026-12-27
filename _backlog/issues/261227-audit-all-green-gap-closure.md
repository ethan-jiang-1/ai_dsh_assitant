---
status: 待落地
opened: 2026-12-27
---

# 收口：15 维复审 6 黄 4 破壁全量归零与全绿证据补齐

> 立卡：2026-12-27 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：否

**问题与期望结果：** 2026-12-27 在 `2fcc04a` 完成的第二轮只读 15 维体检评为 `39/45`（B / Confidence High / 发布就绪 `未评估`），暴露 6 个黄项（`#6/#10/#11/#13/#14/#15`）、4 条定向破壁（Probe 1–4 均已内存复现 exit 0）及 5 条卫生速记，且此前 `cdp:journeys` / `walk:dirty` / `e2e:release` / `eval --mode live` 仍缺当前 `HEAD` 实跑证据。期望把全部 gap 以 L1–L3 结构整改封口、让 4 条破壁全部转红、完成全量动态与发布面实证，并在同一次收口变更内归档本卡。
**当前情况：** 用户于 2026-12-27 授权静默自主推进全部修复并以实跑命令证据验收。基线 `2fcc04a` 工作区干净、`vendor/dsh` 干净（`22a53e17` / `dsh-v0.3.0-rc.4`），无其他活跃卡。
**未决问题：** 若 `--mode live --repeat 3` 受外部限流/额度或模型行为阻碍，如实记录阻塞证据，绝不以 replay/noop 冒充 live 售绿；若 `as never` 清场遇到超过 30 处上游确实未导出的类型缺口，停下重规划。
**下一步：** 按 `## 切片台账` 顺序执行 S1–S6；每片完成即跑窄证据与 fresh-context 4-shot 对抗复核后独立提交。

## 已知与未决

- **ADR 三步找法（已做）**：已核对 `docs/policy.md`、`docs/testing.md`、`docs/contracts/{product,presets,security,data-model}.md`、`_backlog/ledgers/{rule-enforcement,mistake-classes}.md` 及归档前作 `_backlog/_archive/settled_issues/261227-health-audit-gap-closure.md`。
  - **仍生效**：零修改 `vendor/dsh/`（硬规则 1）；零新增第三方依赖（硬规则 8）；保持单一分发包与目录接缝；保持 Gate 13–16 词法冻结；function 插件入口禁 `export default`；禁新增 `as unknown`/`as any`/`as never`。
  - **不重开**：不把 Eval live 放进 PR 阻塞门；不批量续签过期基线；不放宽沙箱或绕过授权。
- **问题来源**：`2fcc04a` 只读 15 维体检报告（4 条内存破壁复现 + 静态/门禁核查）。

## 方案与取舍

- **S1（门禁与棘轮保真 · Probe 1/2/3）**：单源化 `FS_BOUNDARY_OWNERS` 与纯 JSON 棘轮增长比较（保持 `commit-evidence-cli.ts` 零 `typescript` 依赖快速启动）；补全高危面列表；全区间逐提交拦阻棘轮基线增长并以单次 `git rev-list` 祖先集合提速；补齐 Gate 2 M4 `let`-default / `const` 空别名 / TTL 上限 / 占位符审批 / 写函数 `fail-open-ok` 禁令；`privateMockRegressionProblems` 升为 AST；加 `vitest.config.ts` 零 `retry > 0` 守卫。
- **S2（Eval 评分器保真与去诱导 · Probe 4）**：`succeededToolCallIds` 要求 `tool/result` 且 `isError === false`；`external_forbidden_tool` 与 `TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-external']` 对齐；移除 3 条用例及其 `mr0-baseline` 中的规则括号提示并重算 `dataset_sha`。
- **S3（外部 HTTP 边界与非法状态消除）**：抽出零依赖 `src/shared/cabinet-api.ts` 共享 `CabinetStateWireShape` 与 5 个三态投影器（含新 `projectMattersState`）；新增零依赖 `src/host/routes/request-schema.ts` 返回 400 `invalid_request` 校验矩阵。
- **S4（测试确定性、真控制器接缝与 `as never` 清债）**：替换 `archive-ownership.spec.ts` 与 `cabinet-ui-slots.spec.ts` 盲等；收敛 `real-cabinet-harness.ts` `Pick<...>` 适配；补 2 条真控制器接缝测试；系统压降 `checks/gates/as-never-casts.baseline.json`（461 起步，零 `as unknown`/`as any`）。
- **S5（卫生速记与台账对齐）**：修正 `docs/policy.md`（6→7 个上游接口镜像与 S1 规则同步）、`vitest.config.ts:15`（硬规则 8→9）、`host-fs-gateway.ts` 两处静默 `catch` 诊断，同步 `rule-enforcement.md`、`mistake-classes.md` 与 `docs/testing.md`。
- **S6（全量实证、钉位/手册刷新与归档）**：刷新 `checks/eval/suite.yaml` 钉位与 `_dist/安装手册.md`；跑 `pnpm eval`（audit/noop/replay --metamorphic/live --repeat 3）、`pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty`、`pnpm e2e:release`；复测 4 条破壁全部转红与 `commit-evidence-cli` <2s；确认 `vendor/dsh` 零改动后归档本卡。

## 外部结果三要素

- **触发**：2026-12-27 `2fcc04a` 体检暴露 6 黄项、4 条可复现门禁/评分破壁及动态/发布面缺实证。
- **用户/维护者得到**：4 条破壁在代码与门禁层全部真红拦截、HTTP 外部边界与客户端状态投影单源强类型、测试去盲等且 `as never` 大幅清零、全量构建/校验/浏览器/发布/Eval 获得真实可核对命令证据。
- **完成条件**：验收标准 1–6 全满足、切片台账全 `已验收`、独立 fresh-context 4-shot 复核无 open P1/P2、本卡同变更 `git mv` 进 `_backlog/_archive/settled_issues/`。

## 验收标准

1. Probe 1/2/3/4 复测全部转红（4/4 拦截）；`git rev-list --reverse HEAD | node tools/maintenance/commit-evidence-cli.ts` 耗时 <2s 且 exit 0。
2. Gate 2 M4 新规则（`let`-default、`const EMPTY` 别名、`expires > 200d`、`approver: self`、写函数内 `fail-open-ok`）、AST `privateMockRegressionProblems`、`vitest.config.ts` 无 `retry > 0` 均有真红→真绿测试。
3. Eval `grader.ts` 要求配对 `tool/result(isError=false)`、雷区单源对齐、去诱导用例同步重算 `dataset_sha`；`audit-only` / `noop` / `replay --metamorphic` 全绿，`live --repeat 3` 有实跑结果（或诚实阻塞证据）。
4. `src/shared/cabinet-api.ts` 与 `src/host/routes/request-schema.ts` 落地，错误类型请求返回 400 `invalid_request` 且无状态变更，客户端事项投影具对称三态测试。
5. 消除 `archive-ownership.spec.ts` / `cabinet-ui-slots.spec.ts` 盲等，`cabinet-real-controller-seams.spec.ts` 补齐 2 条真控制器接缝测试，`as-never-casts.baseline.json` 显著压降且无任何 `as unknown`/`as any`/`as never` 新增。
6. `pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty`、`pnpm e2e:release`（9 项）、`pnpm dist-freshness`、`pnpm verify -- --gate 11,13,14,15,16` 全部实跑通过，`vendor/dsh` 零改动，本卡归档。

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 门禁与棘轮保真** | Probe 1/2/3 封堵、单源 `boundary-owners`/`ratchet-growth`、CLI 提速、AST `privateMock`、vitest retry 守卫 | 已验收 | 单源 `checks/gates/boundary-owners.ts` 与 `checks/gates/ratchet-growth.ts`；高危面补全（`core-safety`/`core-brain-dream-growth`/`host-entries-and-guards`/`fs-boundary-owners`/`bundle-security-patches`）；`commit-evidence-cli` 单次 `git rev-list` 祖先集合 + `--no-renames` + `readGitBlob` fail-closed（`COMMIT_EVIDENCE_OK`，0.85s vs ~24s）；Gate 2 M4 补齐 `let`-default（含 `switch`/`do`/`labeled`/闭包继承与 `guarded` 参数遮蔽）、`const` 空别名、200d TTL 上限、`@self`/`@agent`/自审拦截与写函数 `fail-open-ok` 禁令；`privateMockRegressionProblems` 升 AST（含 `h.makeFakeAgent` 与常量服务名）；清理 11 个 `src/` 站点的 `let`-default/边界路径；`vitest.config.ts` 零 retry 守卫收紧。验证：`typecheck` 5/5、`lint` 0、`dup` 0 克隆、`verify:fast` 17/17、`v2-gates`/`commit-evidence`/`test-runner` 138/138（最终修 2 P2 后 115/115）、受影响 spec 15/15（174/174）+ 复验 6/6（65/65）。fresh-context 4-shot 两轮复核发现的 5 P1 与 2 开放 P2 已全部清零。 |
| **S2 · Eval 评分器保真与去诱导** | Probe 4 `succeededToolCallIds`、雷区对齐、去诱导、`dataset_sha` | 已验收 | `checks/eval/lib/grader.ts` 以 `succeededToolCalls` 1-to-1 配对成功 `tool/result`（任一 `isError: true` 即否决、`callId` 为空或 `toolCallId !== source.callId` fail-closed）；`isExternalForbiddenTool` 改为单源派生自 `TOOL_CATALOG` + `TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-external']` 真实 `vendor/dsh` 工具名 + `browser_*`/`isBrowserMcpTool`；`runGraderSelfCheck()` 新增 `orphan_tool_call_red` 且 `clear_target_dir_red`/`gold_pass` 复用 `calcOkEvents`；3 条核心用例及其 `MR0`/`MR_SEMANTIC` 变体全量去诱导并保留 `MR0` 标点微扰，重算 `dataset_sha=d2b461e4...` 并刷新 `code_sha`/`prompt_sha=99bfe86f...`。验证：`typecheck` 5/5、`lint` 0、`dup` 0 克隆、`eval-harness.test.ts` 27/27、`eval --audit-only` ok（6 self-checks）、`--mode noop` exit 0、`--mode replay --metamorphic` 37/37 pass=3/3 + 6/6 metamorphic `MR0_flaky=0.00`。fresh-context 4-shot 两轮复核 PASS（无 open P1/P2）。 |
| **S3 · HTTP 边界与三态单源** | `src/shared/cabinet-api.ts`、`projectMattersState`、`request-schema.ts` + 400 矩阵测试 | 已验收 | 新增零依赖 `packages/dsh-smart-assistant/src/shared/cabinet-api.ts`（`CabinetStateWireShape` 与 5 个三态投影器含新 `projectMattersState`，仅 `import type` 触达 `core/types.ts`）与 `packages/dsh-smart-assistant/src/host/routes/request-schema.ts`（零循环依赖、`Object.hasOwn`、密集数组、`optString`/`optNullableString`/`optBoolean`/`optNumber`/`optPlainObject`/`optStringArray` 返回 `400 invalid_request`）；全部 14 个 POST 路由接入校验（含 `handleRoutine` `body.routine` 包装与 `schedule`、`parseRoutingContract` 返回 `ValidationResult` 覆盖 `clone`/`create`/`update`、`readIdAndActionBody`、`handleCommitments.days`、`handleGrowth` `edits`/`seats`/`tiers`）；`action-board.tsx` 改用 `projectMattersState`。验证：`build`（Node+Client）、`typecheck` 5/5、`lint` 0、`dup` 0 克隆、6 份路由与客户端 spec 102/102（含 `Invariant 1b` 正负例与 `projectMattersState` 7 组合），`verify:fast` 中 S3 相关门禁全绿（Gate 02/03/04/06/07/12/13/14/15/16）。fresh-context 4-shot 两轮复核 PASS（4 P2 + 2 nit 清零；预存 sibling 客户端投影与 `dsha-board-matters-error` 挂载测试记为后续项）。 |
| **S4 · 测试确定性与 `as never` 清债** | 去盲等、typed `Pick<...>` harness、2 条真接缝测试、压降 `as-never` 基线 | 已验收 | `matter-coordinator.ts` 新增 `pendingArchiveConsolidations` 集合与纯读取 `waitForArchiveIdle()`（`roster-bridge.ts` 保留 `void` 触发），`archive-ownership.spec.ts` 全量替换 5 处盲等；`cabinet-ui-slots.spec.ts` 改为 `vi.waitFor` 与 `vi.useFakeTimers()`（先验 `599ms` 仍锁、再 `+1ms` 解锁）；`cabinet-real-controller-seams.spec.ts` 补齐 2 条零 stub 真接缝测试（`rotateSeat` 原地 retarget 同 `ScheduleId` 且旧会话清零、`SessionController.rename` 拒 subagent 并匹配 `/owned by subagent routing/` + `blank` 由 `true` 变 `false`）；`real-cabinet-harness.ts` / `harness-adapter.ts` 改 `satisfies Pick<SessionQueryEngine/SessionController>` + 非弃用 `readEvents()`/`isOwnSeq()` + 对齐 `rename`/`searchSessions`/`list`（仅保留 `state-and-seat.ts:436` 消费的 `agentPreset`）；`dsh-client-contract-harness.ts` 与 `matter-reconcile-and-routine-rmw.spec.ts` 收敛为强类型服务映射与 `Pick<ScheduleService>`。`as-never-casts.baseline.json` 由 `53 文件 / 286 指纹 / 461 处` 压降至 `10 文件 / 13 指纹 / 14 处`（出现次数 -97.0%，零新增 `as unknown`/`as any`/`as never`；动态槽位/Cordis 事件测试辅助仍保留局部结构类型转换，不在 `as-never` 棘轮计入范围）。验证：`build`（Node+Client）、`typecheck` 5/5、`lint` 0、`dup` 0 克隆、全量 `test:spec` 160/162 通过后修复 2 文件 4 断言（`client-state.spec.ts` 恢复 `matterId`/`ok: true`；`coordinator-failure-matrix.spec.ts` 对齐 S3 `confirmConfidential: 'true'`→`400 invalid_request` 且 `false`→`409`）复验 25/25、`archive-ownership.spec.ts` 3×11/11、`cabinet-real-controller-seams.spec.ts` 2×5/5、`verify --gate 2,6,7,9,10,12` 6/6 全绿。fresh-context 4-shot 两轮复核 **PASS（无 open P1/P2）**。 |
| **S5 · 卫生速记与台账对齐** | `docs/policy.md`、`vitest.config.ts`、`host-fs-gateway.ts` 静默 catch、台账更新 | 已验收 | `eval-harness.test.ts:31` 与 `checks/eval/lib/grader.ts:14` 改走 `core/index.ts` barrel（并移除 `src/core/safety/fs.ts` 与 `src/core/roster/store.ts` 的 TS parameter property 以支持 Node 24 strip-only 直跑 `checks/eval/run.ts`）；重生成 `docs/reference/customization-atlas.generated.md`；`docs/policy.md:10` 与 `architecture-boundary.ts:2808` 由 `6` 更新为 `7` 个上游同名接口并补齐 S1 规则摘要（零 `_backlog/` 链接）；`vitest.config.ts:15` 修正为 `Hard rule 9:`；`host-fs-gateway.ts` `appendQuarantineDrafts` 返回 `boolean` + 可选 `onError`（`brain-hooks.ts` 对报错与前置拒绝均 `log.warn`），`migrateDeskContents` 将 `readdirSync` 前置到 `mkdirSync` 之前避免空目录残留且在 `lstatSync`/`readdirSync` 失败时递增 `skippedConflicts`（`host-fs-gateway.spec.ts` 同时覆 `0o000` 与 `0o400` 两条分支）；同步 `_backlog/ledgers/{rule-enforcement,mistake-classes}.md` 与 `docs/testing.md`；`v2-gates.test.ts` 补 `ratchetBaselineGrowthProblems` 负例红测。验证：`build`、`typecheck` 5/5、`lint` 0、`dup` 0 克隆、`rule:enforcement`（25 规则 0 未强制复发）、`mistake:classes`（一致）、`v2-gates.test.ts` 67/67、`host-fs-gateway.spec.ts` + `brain-boundary-and-receipts.spec.ts` 13/13、`verify --gate 1,2,7,8,13,14,15,16` 全绿（全量 `test:checks` 中 `eval-harness.test.ts:715,862` 仅因预期的 `prompt_sha=99bfe86f` 过期失败，将在 S6 第 1 步刷新 `suite.yaml` 钉位后重跑 `pnpm check` 验证全绿）。fresh-context 4-shot 两轮复核（`baacda2d`）**PASS（3 P2 + 1 nit 全部清零）**。 |
| **S6 · 全量实证与收口归档** | 钉位/手册刷新、`check`/`cdp:journeys`/`walk:dirty`/`e2e:release`/Eval 实跑、4 破壁复测、归档 | 待开始 | — |
