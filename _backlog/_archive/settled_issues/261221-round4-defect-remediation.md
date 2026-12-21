---
status: 已结
opened: 2026-12-21
---

# 收口：Round-4 缺陷（BUG-774–BUG-847）系统性修复

> 立卡：2026-12-21 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 74/74 缺陷卡已修复归档（BUG-774–847）· `pnpm check` 1197/1197 + verify 17/17 全绿
> 授权：用户 2026-12-21 明示「好啊，bug都得修啊，你就计划计划，看怎么系统性地把它们修好。然后 set up goal 推动落地，静默自主执行，遇到困难自行克服。」——本批全部 72 张（含 2 张 P0 与触及 docs 合同 / 门禁 / 公开行为的例外面）的放行依据。goal：`goal-12994086-e47f-44bd-91a0-56d44d462149`。

**问题与期望结果：** Round-4 审计开出 72 张缺陷卡（`BUG-774`–`BUG-845`：2 P0 + 15 P1 + 55 P2），全部停 `排查中`。期望：按 9 个批次逐张复核根因、写 `## 修好定义` 四轴、落红→绿回归 → `修复就绪` → `修复落地` → `已修` 归档；最终 `pnpm check` 全绿、`vendor/dsh` 零改动、安全边界不放松、不改坏已有契约。

**当前情况：** 审计收口在 `cca02a1`；`_backlog/bugs/README.md` Next BUG ID = 846；活跃 72 张；`pnpm verify:fast` 16 passed / 1 skipped。修复按下方切片推进，每片独立提交锚点。

**未决问题：** 无阻件。

**下一步：** 按 ## 切片台账 逐片推进；每片先写 `## 修好定义` 四轴、翻 `修复就绪`，再落红测 → 修 → 绿 → 翻 `修复落地` → 归档。

## 已知与未决

- 红线：`vendor/dsh` 只读（Gate 5）；`ui-sidebar` 永不禁用；安全合同不放松；不改其它契约。
- 修复顺序：先 P0/安全（R1–R2），再知识库/verify/成长（R3–R5），再 roster/routes/coordinators（R6–R8），再 client/i18n（R9），最后全量收口（R10）。
- 每张卡 `## 修好定义` 按四轴：值域 / 表示 / 时序 / 相反证据；每轴给 `it()` id 或「不适用 + 理由」。
- 反假绿：新回归测试必须见过红（记录 pre-fix 红）；修复后相关 suite + 最终 `pnpm check` 全绿。
- 测试资产：新回归落 `tests/core/round4-*.spec.ts` / `tests/host/round4-*.spec.ts` / `tests/client/round4-*.spec.ts`；对「相反证据」里把 bug 固化成期望的旧断言，按合同裁决改写并在卡内写明。
- 证据：Round-4 探针住 `runtime/tmp/scratch/round4/`（scratch）；卡内已内联逐字输出。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| R1 P0 知识隔离（BUG-782, 783, 846） | 已完成 | `core/knowledge/catalog.ts` | `tests/core/round4-r1-*.spec.ts` + r1b 12/12（修前红）；3 张已归档 |
| R2 IFC 安全围栏（BUG-823–826） | 已完成 | `core/ifc/{tool-policy,paths,tool-catalog}.ts`、Gate 4 | `tests/core/round4-r2-*.spec.ts` + `tests/checks/round4-r2-gate4-ask-user.test.ts` 14/14（修前 11 红）；4 张已归档 |
| R3 知识库其余（BUG-784–794） | 已完成 | `core/knowledge/*`、`host/growth-coordinator.ts`、`host/host-fs-gateway.ts`、`core/types.ts` | `tests/core/round4-r3-knowledge-core.spec.ts` + `tests/host/round4-r3-knowledge-ingest.spec.ts` 32/32（修前 26 红）；11 张已归档 |
| R4 verify（BUG-795–805, 847） | 已完成 | `core/verify/*`、`host/verify-tool.ts`、`host/routes/deliverable-routes.ts` | `tests/core/round4-r4-*.spec.ts` + `tests/host/round4-r4-verify-receipts.spec.ts` 15/15（修前 15 红）+ r4b 2/2；12 张已归档 |
| R5 growth/dream/memory（BUG-806–812） | 已完成 | `host/dream-coordinator.ts`、`core/dream/{plan,policy,schema}.ts`、`core/growth/sleep.ts`、`host/growth-coordinator.ts`、`core/{brain,growth}/proposals.ts` | `tests/core/round4-r5-*.spec.ts` + `tests/host/round4-r5-*.spec.ts` 27/27（修前 25 红）；7 张已归档 |
| R6 roster（BUG-813–822） | 已完成 | `core/roster/*`、`core/brain/seed.ts` | `tests/core/round4-r6-*.spec.ts` 31/31（修前 24 红）；10 张已归档 |
| R7 routes（BUG-827–833） | 已完成 | `host/routes/*`、`host/roster-bridge.ts`、`host/memory-write-facade.ts` | `tests/host/round4-r7-*.spec.ts` 8/8（修前 8 红）；7 张已归档 |
| R8 coordinators（BUG-834–845） | 已完成 | `routine-coordinator.ts`、`inbox-watcher.ts`、`diagnostics-command.ts`、`schedule-helpers.ts` 等 | `tests/host/round4-r8-*.spec.ts` 12/12（修前 12 红）；12 张已归档 |
| R9 client/i18n（BUG-774–781） | 已完成 | `client/contract/{api,i18n-labels}.ts`、`client/board/action-board.tsx`、`client/conversation/sidebar-slots.tsx` 等 | `tests/client/round4-r9-*.spec.ts` + `tests/core/round4-r9-i18n.spec.ts` 13/13（修前 11 红）；8 张已归档 |
| R10 全量收口 | 已完成 | 74/74 归档 + `pnpm check` + verify | 74/74 已归档；`pnpm check` → build / typecheck 5/5 / lint / dup / test 1197/1197 / verify 17/17；`pnpm export-dist` 重导安装手册 |

## 验收标准

1. 72/72 张卡 `git mv` 进 `_backlog/_archive/fixed_bugs/`，frontmatter `status: 已修`，状态行含 `审查：` 与 `去向：`，`## 修好定义` 非空且四轴齐全。
2. 每张缺陷至少 1 条对应回归测试（修复前红 / 修复后绿）；缺陷卡 `## 修好定义` 能指到 `it()` id。
3. `pnpm check` 全绿（build / typecheck / lint / dup / test / verify）；`pnpm verify` Gate 15 的 Next BUG ID 与盘上一致，`_backlog/bugs/` 活跃清单清空。
4. 无 `vendor/dsh` 改动；无安全边界放松；`docs/` 合同同步时点准确。


## 收口结论（2026-12-21）

- 74/74 缺陷卡（`BUG-774`–`BUG-847`）已修复并 `git mv` 进 `_backlog/_archive/fixed_bugs/`，全部 `status: 已修`；其中 `BUG-846/847` 是 R1/R4 修复中邻格发现并当场修复的 2 张。
- 新增回归测试 29 个文件 / 166 个 `it()`（`tests/*/round4-*.spec.ts` 与 `round4-r2-gate4-ask-user.test.ts`），每张缺陷至少 1 条先红后绿的 `it()`。
- `pnpm check` 全绿：build → typecheck 5/5 → lint → dup → test **1197/1197** → verify **17/17**；`pnpm export-dist` 重导安装手册（`_dist` 更新）；`vendor/dsh` 零改动；安全边界不放松。
- 审查：agent — 全量 check 绿（另：首跑 `real-loop-replay-and-chaos` 一例 TIMEOUT 抖动，单跑 16/16 绿，第二次全量 check 1197/1197 绿）；去向：none。
