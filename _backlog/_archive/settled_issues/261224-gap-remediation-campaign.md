---
status: 已结
opened: 2026-12-24
closed: 2026-12-24
---

# 收口：15 维体检 GAP 全面弥补专项（S1–S7）

> 立卡：2026-12-24 ｜ 结案：2026-12-24 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent ｜ 可关闭：是

**问题与期望结果：** 2026-12-24 对 commit `00c11c5` 执行 15 维健康度与防腐体检（视角 A / L1 漏斗）发现 2 项红灯（#13 历史复发流与前提熔断、#15 L4 概率行为防线）与 9 项黄灯，并实证 3/3 定向破壁成立（M4 `if` 折叠漏 14 处、M3 动态 fs/`rmSync` 逃逸、`pre-push` 高危面门禁未入 CI 且漏返工热点）、`rule:enforcement` 退出码 1（3 条 MUST HANDLE）、5 份无到期基线 863 项永久豁免及 `eval --audit-only` 滞后 370 提交假绿。用户明确要求自主推进全面弥补全部 GAP。
**当前情况：** S1–S7 全部落地并经全量地板验真（含 S1/S3/S4 独立 fresh-context 4-shot 对抗复核与原地修绿）：3 条破壁全部封死并经先红后绿负例验证；`rule:enforcement` 退出码 0（0 MUST HANDLE）；M6/M2/M13 完成 L1 结构断根与熔断；5 份棘轮基线全部带 `_meta` TTL 且 `src/client/` 零 `as never`；`webui-ux-walk.ts` 消除固定 `sleep`；零 stub 真 DSH Web-plane 接缝测试落地；L4 Eval 消灭 370 提交滞后假绿、补齐 2 例不相关负向控制与 A/B 换序位置偏置校验并接入 `e2e.yml` 定时任务。
**未决问题：** 无。
**下一步：** 已归档收口。

## 外部结果三要素

- **触发**：2026-12-24 15 维只读体检评出 `32/45`（`C` 级）与 3 条破壁成立，用户授权自主弥补全部 GAP。
- **用户得到**：3 条破壁全部封死并经先红后绿负例验真；`pnpm rule:enforcement` 退出码 0；M6/M2/M13 高频复发前提完成 L1 收口与机械熔断；5 份历史基线全部具备到期日/原因/审批人元数据并压低历史债务；`webui-ux-walk.ts` 消除固定 `sleep`；真实 DSH Controller 接缝测试落地；L4 Eval 消灭 370 提交滞后假绿、补齐不相关负向控制与 A/B 换序校准并接入 `e2e.yml` 定时任务。
- **完成条件**：S1–S7 全部落地且 `pnpm check`、`pnpm probe:gates`、`pnpm rule:enforcement`、`pnpm eval -- --mode replay --metamorphic`、`pnpm cdp:journeys`、`pnpm walk:dirty`、`pnpm e2e:release` 全绿，`_dist/安装手册.md` 与图谱同步，高危切片完成 fresh-context 对抗复核。

## 已知与未决

- **历史 ADR 与否决边界核对**：已核 [`docs/policy.md`](../../../docs/policy.md)、[`docs/testing.md`](../../../docs/testing.md)、[`notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md`](../../../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md)、[`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 与 [`_backlog/triggers.md`](../../triggers.md)：
  1. 不新增 Gate 17/18，新 AST/边界守卫挂在现有 Gate 2、`checks/test/lanes.ts` 与 `tests/checks/protection-floor.test.ts`；
  2. 不扩容 Gate 13–16 词法规则；
  3. 严禁修改 `vendor/dsh/`；
  4. `pnpm eval` 保持 opt-in 不阻塞普通代码 PR，`judge` 保持离线校准不作 PR 阻断门；
  5. 新测试按域命名（禁 `roundN-*` 与 `it('BUG-NNN: ...')`）。

## 方案与取舍

按 7 个垂直切片推进：先封堵已被破壁的确定性防线（S1–S2），再做高频复发前提的 L1 结构断根（S3），随后治理历史基线 TTL 与客户端非法状态（S4）、测试真实度与防 flake（S5）、最后校准 L4 概率防线（S6）与全量发版验收收口（S7）。

## 验收标准

1. **破壁归零**：`collectFailOpenCollapses` 覆盖 `if`/`switch` 与单双引号；`collectRawFsImports` 覆盖动态 `import`/`getBuiltinModule`/`createRequire`/`export from`；`hostFsGatewayProblems` 覆盖 `rmSync`/`renameSync`/`unlinkSync`/`writeFile`；`commit-evidence` 覆盖全部高危返工热点并接入 `.github/workflows/ci.yml`；以上均有先红后绿负例。
2. **规则账本清零**：`pnpm rule:enforcement` 退出码 0（`unenforced-and-recurring === 0`）；`tests/checks/protection-floor.test.ts` 锁死 16/16 道门均具负例覆盖；`checks/test/lanes.ts` 拦截测试中 `retry`/`retries`。
3. **L1 断根与熔断**：3 处 JSON fence 解析合并至 `src/core/safety/parse.ts` 单源；非边界文件零裸 `rmSync`/`renameSync`/`unlinkSync`；`routes/shared.ts` 损坏提案透传错误不静默折空；MCP 工具策略对未声明路径契约的写型工具 fail-closed；`backlog:close-bug` 与 `mistake-classes` 对同类达到熔断阈值强制要求结构性根治声明。
4. **基线 TTL 与状态收敛**：5 份历史基线均带 `meta: { owner, reason, expires }` 且过期即红；`src/` 消除 `as never` 并禁新增；`CabinetStateSnapshot` 补齐互斥生命周期投影并清理首批可消化基线与 `roundN-*` 文件。
5. **测试真实度**：`probes/cdp/webui-ux-walk.ts` 消除固定 `sleep` 等待改为条件等待；新增不经 stub `sessionController`/`sessionQuery` 的真 DSH Controller 宿主接缝测试。
6. **L4 概率防线**：`checks/eval/lib/config-audit.ts` 对 prompt 变更后滞后 `pins` 报红（带显式 `--allow-stale-pins` 逃生口）并强制存在不相关负向控制用例；`checks/eval/cases/` 新增独立负向控制用例；`judge-calibration.ts` 补齐 A/B 顺序互换一致性校验；`suite.yaml` pins 同步当前提交；`.github/workflows/e2e.yml` 接入定时 `eval --mode live --repeat 3`。
7. **全量验证地板**：`pnpm check`、`pnpm probe:gates`、`pnpm rule:enforcement`、`pnpm eval -- --mode replay --metamorphic`、`pnpm cdp:journeys`、`pnpm walk:dirty`、`pnpm e2e:release` 全绿，且 `git -C vendor/dsh status --porcelain` 为空。

## 切片台账

| 片 | 目标 | 状态 | 证据 / 锚点 |
|---|---|---|---|
| S1 | 封堵 M3/M4 破壁、收口非边界写删与 `routes/shared.ts` 损坏透传、清零 `src/` `as never` | 已完成 | `pnpm check:quick` + `v2-gates.test.ts`(62/62) + 6 host/client spec(59/59)；fresh-context 4-shot 审出 4 P1 + 3 P2 全部当场修绿；`raw-fs-imports.baseline.json` 38→37 |
| S2 | 封堵 `pre-push`/CI 破壁、补齐 16/16 门负例地板、清零 `rule:enforcement` 3 条 MUST HANDLE 与测试禁 retry | 已完成 | `pnpm rule:enforcement` 退出码 0（0 MUST HANDLE）；`ci.yml` 接入 `commit-evidence-cli`；4 套 checks 单测 57/57 + 5 工程 typecheck + 0 告警 lint + 0 克隆 dup |
| S3 | L1 断根 M6 单一 JSON fence 解析器、M2 MCP 声明式路径契约与 M13 熔断卡口 | 已完成 | `safety/parse.ts` CommonMark §4.5 单源解析取代 3 处正则；`ToolPolicy.pathArgs` + `extractDeclaredPathArgs` 同源覆盖 `guard.ts`/`ifc-hooks.ts`；`backlog:close-bug` 机械熔断；fresh-context 4-shot 审出 5 P1 + 3 P2 全修绿（7 spec 120/120 + checks 9/9） |
| S4 | 5 份基线 TTL 元数据化、客户端状态互斥联合化与历史基线/`roundN-*` 减债 | 已完成 | 5 份棘轮基线全部补齐 `_meta`（reason/owner/approver/expires）并在 Gate 2 / `lanes.ts` / 生成器强校验（禁 `__proto__` 与非法日期）；`SlotComponent` 消除 `src/client/` 全部 19 处 `as never` 且 Gate 2 禁增；`projectCabinetLifecycle` / `project*State` 互斥联合并接入 6 处客户端视图；合并 2 份 `roundN-*` 套件（74→72、BUG 标题 657→654）；fresh-context 4-shot 审出 2 P1 + 3 P2 全修绿（7 套件 148/148 + Gate 2 + 5 工程 typecheck + 0 告警 lint + 0 克隆 dup） |
| S5 | 清理 `webui-ux-walk.ts` 固定 `sleep` 为条件等待 + 真实 DSH Controller 宿主接缝 spec | 已完成 | `probes/cdp/probe-utils.ts` 新增 `waitForCondition`、`webui-ux-walk.ts` 全量消除固定 `sleep`/`wait` 改用条件轮询 + `waitForLayoutStable`（`pnpm walk:dirty` 18/18 真 Chrome 绿）；新增 `tests/host/cabinet-real-controller-seams.spec.ts`（零 stub 真启 DSH Web 平面 `sessionController`/`workspaceRegistry`/`sessionQuery`/`schedule`/`cabinet-roster`，3/3 绿；Gate 2 + 5 工程 typecheck + 0 告警 lint + 0 克隆 dup） |
| S6 | 校准 L4 Eval（SHA 漂移拦截 + 不相关负向控制 + A/B 换序校验 + 定时 `e2e.yml` + 刷新 pins） | 已完成 | `config-audit.ts` 新增 `evalPinStalenessProblems`（提示词面变动或 code_sha 漂移超限即红，`--allow-stale-pins` 显式放行）与 `requireNegativeControls`（强制 >=2 例只读无考场词负向控制）；新增 `cluster_unrelated_negative_controls.yaml`（2 例）；`judge-calibration.ts` 新增 `evaluateOrderSwapConsistency` 盲测 A/B 换序位置偏置拦截；刷新 `suite.yaml` pins 至 `5ccaf32`；`.github/workflows/e2e.yml` 接入定时 `eval --mode live --repeat 3`；`eval --audit-only` + `eval --mode replay --metamorphic`(37/37 `pass^3=1.00`, 6/6 MR0 0% flaky) + 31/31 单测 + 5 工程 typecheck + 0 告警 lint + 0 克隆 dup |
| S7 | 刷新 `_dist/安装手册.md`、全量门禁/CDP/发版冒烟验收、15 维复评与归档收口 | 已完成 | `pnpm docs:atlas` 同步图谱；`pnpm export-dist` 刷新 `_dist/安装手册.md`；`pnpm verify` 17/17、`pnpm rule:enforcement` 0 MUST HANDLE、`pnpm probe:gates` 29/29、全量 Vitest `1519/1519`（201 文件）、`pnpm cdp:journeys` 12/12（`approvalAsks=0`）、`pnpm walk:dirty` 18/18、`pnpm eval -- --mode replay --metamorphic` 37/37（`pass^3=1.00`）、`pnpm e2e:release` 9/9 全绿；`vendor/dsh` 严格零改动 |

## 关闭条件

S1–S7 全部落锚且全部验收标准通过真实命令验绿、高危切片完成 fresh-context 对抗复核后，翻 `status: 已结`、`可关闭：是` 并同提交归档至 `_backlog/_archive/settled_issues/`。
