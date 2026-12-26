---
status: 已结
opened: 2026-12-26
---

# 推敲：借鉴 `02-deep-modules-and-layout` 的机械入口边界与 core interface 取舍

> 立卡：2026-12-26 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent — 独立 fresh-context 4-shot 审查 PASS（首轮抓出接线缺口已补 gate probe），全量 check 与 probe:gates 绿 ｜ 去向：none ｜ 可关闭：是 ｜ 结案：2026-12-26

**问题与期望结果：** 外部方法包 `02-deep-modules-and-layout` 提出深模块词表、机械目录/入口边界、Hotspot 巡检、Design It Twice 与规则落位。本轮先走研究：回答哪些本仓已有、哪些值得借、哪些照搬会误伤，并把有把握的候选钉成可以 promote 的形状。
**当前情况：** 研究题 [`261226-deep-modules-and-layout`](../research/261226-deep-modules-and-layout/README.md) 的四份材料已经写完。主要事实：
- Gate 01 的 `coreBarrelAccessProblems` 已守住 host/client → `core/index.ts` / `core/types.ts`；`tests/` 仍有 7 个文件、11 条 deep import 进 core 子目录（26 个符号全部已在 barrel 中），且 Gate 01 的语料目前不含 tests。
- 按 TS AST 区分 type-only 后，`src` 的 value 导入图 0 环；只有 2 条纯 type-only 环（`core/roster/types.ts` ↔ `core/ifc/tool-policy.ts` 等）。照抄 `no-circular` 会先红在无害类型环上。
- 12 个 git 变更热点的 fresh-context 巡检 0 个候选（唯一推荐：无需动刀）；29 条 roster-bridge 门面转发、cabinet-routes handler、dispatch-settlement 等都过了 Deletion / Surface Reduction 的反证。
- core 公开 interface 的 Design It Twice 拿到三套互斥方案（`openCore` façade / 每能力 `public.ts` / 默认动词 + `advanced`），三尺对比后**强推荐维持现状两 barrel，只做 M1 的 P1**。
- [M4 深潜审计](../research/261226-deep-modules-and-layout/261226-04-p1-deep-risk-audit.md) 已把完整 P1（15 个文件）临时改到工作树并全量验证：`test:spec` 162 文件 / 1217 测试全过、`typecheck` 5 程序全过、全仓 `lint` exit 0、`verify` 17/17、Gate 01 红绿对照通过；随后已 `git checkout --` 全部回退，HEAD 只剩调研文件。无源码/接口/构建/数据迁移风险。
**已拍板：** 按 P1 落地（M4 深潜已证技术安全、高置信）；接受「core interface 不重切、维持两 barrel」的推荐；其余不借项见 `## 方案与取舍`。
**结果：** 已按 P1 落地并验收，证据记在 `## 切片台账`；本卡与研究题同变更归档。

## 已知与未决

- **ADR 三步找法**：已读 [`docs/architecture.md`](../../../docs/architecture.md)、[`docs/policy.md`](../../../docs/policy.md)、[`docs/testing.md`](../../../docs/testing.md)，以及 [`2026-12-10 单包目录接缝`](../../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md)、[`2026-12-05 薄宿主单责协调`](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md)；扫了 `notes/rejected/` 与 [`_backlog/triggers.md`](../../triggers.md)。
  - **已满足/仍生效的边界**：单包目录接缝已否决拆包；Gate 01 已是 host/client→core 的唯一机械入口；四协调器拆分已定为验证过的设计；`docs/policy.md` 要求新机械门禁直接对应可复现的产品级缺陷类。
  - **不重踩**：没有提议给 core 加第二适配器、没有提出拆新包/引入重包/装 dependency-cruiser。`no-circular` 不借的理由已在材料里（value 图干净、只有 type-only 环、无产品缺陷证据）。
- **调研材料**：
  - [M1 机械入口边界与测试接缝](../research/261226-deep-modules-and-layout/261226-01-boundary-mechanics-and-test-seam.md) — 五条规则对账、E1–E4 实测、P1/P2；
  - [M2 热点巡检与方法取舍](../research/261226-deep-modules-and-layout/261226-02-hotspot-scan-and-method-fit.md) — 0 候选、适用边界；
  - [M3 Design It Twice: core interface 三案](../research/261226-deep-modules-and-layout/261226-03-design-it-twice-core-interface.md) — 三案对比与强推荐。
  - [M4 P1 深潜与风险审计](../research/261226-deep-modules-and-layout/261226-04-p1-deep-risk-audit.md) — 临时落地实验全量证据、风险清单与回退记录。

## 方案与取舍

- **P1（本卡落地）**：测试改走 core barrel（7 文件 11 条 import）+ Gate 01 把 `tests/**/*.ts` / `*.tsx` 纳入 `coreBarrelAccessProblems` 语料 + prove-it-red 负例 + 现态文档同步。零产品行为变化，不需要新增依赖或接口导出。
- **P2（不做）**：`no-circular` 门禁、`tests-folder-is-private` 门禁、跨子域入口边界。理由见 M1。
- **P3（不做/未来重开）**：core interface 的三套重切方案全部不采纳，维持 `index.ts` + `types.ts`。若未来出现明确 Spec 或用户点名痛点，再用 M3 三案当起点。
- **不做**：不要在本轮新建 `GLOSSARY.md`、不要改根 `AGENTS.md` 的导航结构、不要常驻化 hotspot 扫描。理由见 M2。

## 外部结果三要素

- **触发**：[M4 P1 深潜审计](../research/261226-deep-modules-and-layout/261226-04-p1-deep-risk-audit.md) 已实测：临时落地 15 文件后全量 spec/typecheck/lint/verify 全绿、Gate 01 红绿对照通过，随后回退。
- **用户/维护者得到**：`tests/` 与 host/client 共用 `core/index.ts` 的 barrel 接口；Gate 01 机械挡住测试再次深插 core。
- **完成条件**：下面 4 条验收标准全满足、切片台账全 `已验收`，并把本卡与研究题同变更归档。

## 验收标准

1. `tests/` 的 7 个文件、11 条 `src/core/**` 深插全部改经 `core/index.ts`；不改 `src/**`、不新增导出/依赖/tsconfig。
2. Gate 01 把 `tests/**/*.{ts,tsx}` 纳入 `coreBarrelAccessProblems` 语料（保留空语料自保），报错文案与注释覆盖 tests，并在 `tests/checks/v2-gates.test.ts` 增一条 tests 深插的 prove-it-red 负例；注入深插时 `pnpm verify --gate=1` 红并点名，恢复后绿。
3. 现态文档同步：`docs/policy.md` 门 01、`docs/architecture.md`、`docs/contracts/product.md`、`packages/README.md`、`AGENTS.md`、`checks/gates/README.md`。
4. `pnpm check`（build → typecheck → lint → dup → test → verify）与 `pnpm probe:gates`（checks/ 改动强制）全绿；本卡 `审查：agent — …`、`去向：none`、`可关闭：是` 后同变更归档（研究题也随迁）。

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 测试入口** | 7 个测试文件 11 条 import → `core/index.ts` | 已验收 | 只改 7 个测试文件 11 条 import 路径；零 `src/**`/导出/依赖/tsconfig 改动。26 个符号均已在 barrel：`pnpm check` 全量 215 文件 / 1646 用例通过（typecheck 5 程序、lint、dup 全过）。 |
| **S2 · Gate 01 扩语料 + 文案** | `checks/verify/run.ts`、`checks/gates/architecture-boundary.ts`、7 处现态文档/note | 已验收 | tests 语料 227 文件（`.ts` + `.tsx`）纳入 `coreBarrelAccessProblems`，保留 `nonEmptyCorpusProblems`；`pnpm verify` 17/17；`docs/policy.md` 门 01、`docs/architecture.md`、`docs/contracts/product.md`、`packages/README.md`、`AGENTS.md`、`checks/gates/README.md` 与 `notes/implemented/...single-package-directory-seam.md` 已同步 host/client/tests。 |
| **S3 · 负例与全量证据** | `tests/checks/v2-gates.test.ts` tests 深插负例；`tools/maintenance/probe-gates.ts` + `gate-probes.baseline.json` 新探针；`pnpm check`、`pnpm probe:gates` | 已验收 | `v2-gates.test.ts` 65/65（含新 tests 深插负例）；`pnpm check` **215 文件 / 1646 用例**通过、verify 17/17、build/typecheck/lint/dup 全绿；`pnpm probe:gates` **34/34**。Mutation：把 `run.ts` 的 sources 退回 `nonCoreSources` → 新探针 `gate-01-测试深插核心子目录` MISS、33/34、exit 1；恢复 → 34/34。独立 fresh-context 4-shot 审查 PASS（首轮抓到接线缺口，补 probe 后关闭）。 |
| **S4 · 收口归档** | 本卡审查/去向/可关闭；`git mv` 至 `_backlog/_archive/settled_issues/`；研究题整目录迁 `_backlog/_archive/research/`；两处索引移除/补行；链接重算 | 已验收 | 同变更归档（见提交）；活跃 issues/research 索引移除本卡与本题，archive 两索引补行；`pnpm verify` 17/17 收尾。 |

## 关闭条件

- 用户对 P1 与「维持两 barrel」给出拍板并在本卡记录；P1 若做，按 `待落地` 的验收标准收口；
- 三份材料 `已定性` 且 `> 产出的卡：` 已链本卡；本卡关闭时研究题若失去最后一个活消费者则同变更归档；
- 不借项已写明理由与重启条件（适用时留 trigger / rejected note）。
