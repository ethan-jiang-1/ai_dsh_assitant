---
status: 已结
opened: 2026-12-03
毕业：做现在
去向：notes/implemented/process/2026-12-03-anti-drift-guardrails.md
---

# 12 维健康度全绿收口与防漂移机械纪律建设

> 目标：针对 `HEAD 6a5758e` L1 只读体检暴露的 8 个黄项（总分 `28/36`、开发就绪 `B`、发布状态 `有缺口`），按垂直切片逐项清零至 **12/12 全绿（`36/36`，开发就绪 `A`，发布状态 `已证据`）**，并将「绿后渐漂为黄/红」的真实根因沉淀为机械门禁与反例测试，防止退化复发。

## 外部结果三要素

- **服务对象与触发点**：接手本仓的维护工程师、装包用户与 CI 发布检查。
- **可观察状态变化**：
  1. `src/roster.ts` `/routine` 命令注册纳管进 `cmdCtx.effect`，`cabinet-core` 与 `/api/cabinet.desk` / `readCitedSource` 暴露结构化 `forbiddenReason` / `CabinetApiError.errorCode`，`src/client/` 消除自研错误字符串正则分支且保持在 `<= 3,000` 预算内（当前 `2,984` 行并同步 `src/client/index.ts:1` 注释）；
  2. `packages/dsh-smart-assistant/README.md` 与 `bootstrap.mjs` 契约一致（明示 `_dist/bootstrap.mjs` 与 tarball 边界，且拒绝或正确处理源码态 `workspace:` 依赖）；`vendor/UPSTREAM.md` override 计数、`tsconfig.scripts.json` `exclude` 与根下遗留 `.tmp/` 清零；
  3. 废弃私 mock（`makeFakeAgent` 及遗留 `ctx.provide('tools'|'agents'|'systemPrompt', fake)`）迁出到 DSH 官方 harness / 纯核测试；
  4. 新增并固化防漂移机械门禁（未竟切片禁结案、client `err.message` 正则防回潮、私 mock 回归阻断、`tsconfig.scripts.json` 零 exclude、override 台账双向对齐）及对应负例测试；
  5. `.github/workflows/ci.yml` 补齐 `pnpm release-smoke`，刷新 `_dist/`，全量门禁与只读实证绿灯。
- **端到端验证条件**：`pnpm check`、`pnpm pack-parity`、`pnpm release-smoke`、`pnpm install-parity`、`pnpm bootstrap-guards-smoke`、`pnpm probe:gates`、`pnpm diagnose` 全绿，且 `git -C vendor/dsh status --porcelain` 为空。

## 问题与期望结果

### 体检暴露的核心缺口（`HEAD 6a5758e`）

1. **包与自举契约漂移（维 2）**：`packages/dsh-smart-assistant/README.md` 指示 tarball 用户直接执行 `node bootstrap.mjs --cleanup-legacy`，但 tarball 内并无 `bootstrap.mjs`（它作为同级产物由 `export-dist.mjs` 单独产出）；直接对仓内源码目录跑 `bootstrap.mjs` 时，`npm pack` 会带出未解析的 `workspace:^` peerDep。
2. **生命周期与结构化错误（维 3 / 维 12）**：`src/roster.ts` `/routine` 注册返回值未接入 `cmdCtx.effect`；`src/client/` 两处对本仓 API 错误做了脆弱的 `err.message` 正则匹配。
3. **跨文件事实漂移（维 7）**：`src/client/index.ts:1` 注释写 `<= 2,500 LOC` 而 Gate 7b 已是 `3,000`；`vendor/UPSTREAM.md:15` 写 `10 条裸 - id: 覆盖` 而实际为 16 条；`packages/dsh-smart-assistant/README.md:79` 回链已归档的 `TL-S10`。
4. **资产代谢失控（维 8 / 维 11）**：`tests/host/cabinet-host-and-roster.spec.ts` 仍保留 ~2,880 行 `makeFakeAgent` / `ctx.provide` 废弃私 mock；`tsconfig.scripts.json` 通过 `exclude` 豁免 `tools/maintenance/repair-vendor-artifacts.mjs`（内部仍引用不存在的 `tests/composition/preset-composition.spec.ts`）；仓库根残存 `.tmp/` 空目录。
5. **内环余量与门禁盲区（维 9 / 维 10）**：`src/client/` 已达 `2,985 / 3,000` LOC（仅差 15 行触红）；`.github/workflows/ci.yml` 未跑 `pnpm release-smoke`；`_dist/` 产出落后于当前 `HEAD`。

### 为什么「总是从绿写成黄/红」（根因与防漂移机制）

- **直接根因示例**：`_backlog/_archive/settled_issues/261130-dsh-test-ladder-adoption-and-gap-closure.md` 在切片 `TL-S6`（清理 `makeFakeAgent`）仍标注 `待推进` 时，却填了 `可关闭：是` 并移入 `_archive/settled_issues/`；Gate 15 只检查了卡头元信息与索引存在性，未拦截「台账仍有未竟项却提前结案」，导致债务彻底脱离台账视野。
- **治理原则**：所有已知会复发的漂移点（未完结就归档、client 行数与预算脱节、私 mock 回潮、err.message 正则分支、tsconfig exclude 逃逸、override 台账数字失真、文档引用不存在的路径）均转化为 `checks/gates/` 机械硬门禁 + `tests/checks/v2-gates.test.mjs` 负例测试。

## 方案与取舍

| 候选方向 | 取舍 | 理由 |
|---|---|---|
| 仅手动修完 8 项黄项，不加新门禁 | 弃用 | 无法阻止后续迭代再次「未完结提前归档 / 私 mock 回潮 / 台账数字漂移」 |
| 将反漂移约束全部纳入 `checks/gates/` 并在 `v2-gates.test.mjs` 配 prove-it-red 负例 | 采纳 | 直接入 `pnpm verify` 与 CI，与既有 16 条机械门禁同层执行 |
| 对 `cabinet-host-and-roster.spec.ts` 的唯一行为先盘点再迁入真 harness / pure core，删除 `makeFakeAgent` 重复壳 | 采纳 | 保留真实行为覆盖、消除 `docs/testing.md` 明令废弃的私 mock，不靠删除断言刷绿 |

## 切片台账

| ID | 范围与内容 | 状态 |
|---|---|---|
| `HG-S1` | 生命周期收尾（`roster.ts` effect）+ 结构化错误（`forbiddenReason` / `CabinetApiError`）+ `src/client/` 对齐 `<= 3,000` 预算（`2,984` LOC） | 已落地 |
| `HG-S2` | 包契约与自举修复（`packages/dsh-smart-assistant/README.md`、`bootstrap.mjs` `workspace:` 护栏、`bootstrap-and-release.test.mjs`） | 已落地 |
| `HG-S3` | 单一事实源与遗留债务清理（`vendor/UPSTREAM.md`、`tools/maintenance/repair-vendor-artifacts.mjs` + `tsconfig.scripts.json`、清理根 `.tmp/`） | 已落地 |
| `HG-S4` | `FakeAgent` 与私 mock 迁移收口（`tests/host/` 全量迁入真 `Agent` + `mountAgentLoopTestDependencies`，全仓私 mock 清零） | 已落地 |
| `HG-S5` | 防漂移机械门禁 + 负例测试 + `docs/policy.md` 同步（Gate 15/2/6/7b/8 强化及 `v2-gates.test.mjs`） | 已落地 |
| `HG-S6` | CI `pnpm release-smoke` 补齐与 `_dist/` 全新导出 | 已落地 |
| `HG-S7` | 全量门禁/实证验收、沉淀防漂移 `notes/implemented/process/` Note、归档结卡并重跑 12 维复评 | 已落地 |

## 阶段全量体检（Agent Notes Corpus Audit）

- **保留活跃（14 篇）**：既有 12 篇 + 新建 [`2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) + 就地更新 [`2026-11-30-dsh-test-ladder-adoption.md`](../../../notes/implemented/testing/2026-11-30-dsh-test-ladder-adoption.md)（标记 `FakeAgent` 全仓清零取代旧收窄决定），全部引用通过门禁 16；
- **删除**：0 篇；**归档**：0 篇新增（既有 1 篇历史归档 `2026-11-29-v3-quick-chat-and-first-mile-ux.md` 封条一致）；
- **Rejected 保留（1 篇）**：`2026-11-27-v1-pivot.md`（仍防止回退 V1 方向）；`proposed/`：0 篇。

## 实跑验证摘要（收口终验）

- 附带修复：`probes/cdp/frozen-journeys-core.mjs` `launchFrozenCdpPage` 补全 `settle: close`（消除 `J1..J5` 结束后 `page.settle is not a function` 异常及 Chrome 进程挂留），重跑 `pnpm cdp:journeys` 5 条冻结浏览器旅程全部通过（`consoleProblems=0, exceptions=0`）；
- `pnpm check`：`typecheck`（含零 `exclude` 的 `tsconfig.scripts.json`）+ `pnpm test`（53 文件、`328/328` 执行用例通过，仅无 Key 车道 1 处自跳可见标注）+ `pnpm verify`（`wiring` + 16 项门禁全绿）；
- 发布实证：`pnpm export-dist`、`pnpm pack-parity`、`pnpm bootstrap-guards-smoke`、`pnpm install-parity`、`pnpm release-smoke`、`pnpm probe:gates`（7/7）、`pnpm diagnose`（0 smells）均实跑通过；`vendor/dsh` 保持完全只读（`git -C vendor/dsh status --porcelain` 为空）。

## 验收标准

- 所有 7 个切片均为 `已落地`，本卡通过全部门禁校验且无任何未竟项；
- `pnpm check`、`pnpm pack-parity`、`pnpm release-smoke`、`pnpm install-parity`、`pnpm bootstrap-guards-smoke`、`pnpm probe:gates`、`pnpm diagnose` 均实跑通过；
- `vendor/dsh` 保持完全只读（`git -C vendor/dsh status --porcelain` 为空）；
- 12 维健康度复评：A/B/C 三组 `36/36`（0 红 0 黄 0 `U`），开发就绪 `A`，发布状态 `已证据`。

## 仍未取

- 无（所有 7 个切片与 12 维健康度目标已收口，仅需真模型 Key 的 `tests/live/*.live.e2e.ts` 按既定无 Key 策略保持可见 `SKIP`）。

可关闭：是
