---
topic: P1 深潜：测试改走 core barrel + Gate 01 纳入 tests 的临时落地实验与风险审计
intent: 在 promote 前把 P1 临时改到工作树，跑全量 spec、typecheck、lint、verify 与红绿对照，逐条排除兼容性/循环/环境/误伤风险并记录未跑项
---

# M4 · P1 深潜：临时落地实验与风险审计

> 前置：[M1 的 P1](261226-01-boundary-mechanics-and-test-seam.md)。结论前置：**技术上高置信，相关证据全绿。**（落地后记：用户拍板后已按同一方案正式落地并新增永久 gate probe，见[产出卡](../../settled_issues/261226-deep-modules-and-layout-adoption.md)；下述“回退/等拍板”是落地前审计时的状态。）
> 实验方式：把完整 P1 临时改到工作树（15 个文件），跑完证据后 **`git checkout --` 全部回退**；HEAD 仍是 `49c63a2`，本轮没有留下任何生产/测试代码 diff。临时 patch 存档在 `runtime/tmp/scratch/deep-modules-research/p1-simulated.patch`（ignored，不入树）。

## 一、实验中的完整改动面（15 文件）

| 面 | 文件 | 改动 |
|---|---|---|
| 测试入口 | [`tests/checks/gate4-ask-user.test.ts`](../../../../tests/checks/gate4-ask-user.test.ts) · [`tests/client/growth-action-parity.spec.ts`](../../../../tests/client/growth-action-parity.spec.ts) · [`tests/client/reader-and-markdown.spec.ts`](../../../../tests/client/reader-and-markdown.spec.ts) · [`tests/core/markdown-scan-invariants.spec.ts`](../../../../tests/core/markdown-scan-invariants.spec.ts) · [`tests/core/memory-boundaries.spec.ts`](../../../../tests/core/memory-boundaries.spec.ts) · [`tests/core/schema-sync.spec.ts`](../../../../tests/core/schema-sync.spec.ts) · [`tests/host/host-fs-gateway.spec.ts`](../../../../tests/host/host-fs-gateway.spec.ts) | 7 文件、11 条 import 的说明符改为 `core/index.ts`；全部符号已由 barrel 重导出 |
| 门禁语料 | [`checks/verify/run.ts`](../../../../checks/verify/run.ts) | Gate 01 增加 `testSources = walk(repoRoot/tests, ['.ts', '.tsx'])`，加 `nonEmptyCorpusProblems` 空语料自保，把 `[...nonCoreSources, ...testSources]` 送给 `coreBarrelAccessProblems` |
| 门禁文案 | [`checks/gates/architecture-boundary.ts`](../../../../checks/gates/architecture-boundary.ts) | 注释与报错从 host/client 扩为 `host/client/tests`；检查函数本体逻辑未改 |
| 现态契约 | [`AGENTS.md`](../../../../AGENTS.md) · [`checks/gates/README.md`](../../../../checks/gates/README.md) · [`docs/architecture.md`](../../../../docs/architecture.md) · [`docs/contracts/product.md`](../../../../docs/contracts/product.md) · [`docs/policy.md`](../../../../docs/policy.md) · [`packages/README.md`](../../../../packages/README.md) | 各加「测试」二字/一句，让 barrel 纪律的契约与门禁一致 |

**没有改**：`src/core`、`src/host`、`src/client`、`package.json`、任何 tsconfig、任何导出清单、任何磁盘持久化格式。也没有新增依赖。

## 二、实际跑过的证据（临时改动树上）

| 命令 / 实验 | 结果 |
|---|---|
| `pnpm exec vitest run` 那 7 个文件 | **7 passed（72 tests）**，15.70s |
| `pnpm test:spec` | **162 files / 1217 tests passed，0 failed**，271.9s（spec lane） |
| `pnpm typecheck` | **5 个程序全过**（core/host/client/test/scripts），13.35s |
| `pnpm lint`（全仓 oxlint type-aware） | exit 0 |
| `pnpm verify` | **17/17 checks passed**（含 Gate 07 构建新鲜度、Gate 13–16 文档门禁） |
| `pnpm verify --gate=1` | pass |
| Gate 01 扫描 `tests/**` 的模拟（227 个 `.ts/.tsx`） | 改写前恰好 **11 条**，正是那 7 个文件的 11 条；改写后 **0** |
| Pass → Fail → Pass | 临时把 `tests/core/schema-sync.spec.ts` 的一行改回 `core/roster/pack.ts` → Gate 01 exit 1，点名该文件与说明符；恢复 → `verify --gate=1` pass |
| `tests/checks/v2-gates.test.ts` + `tests/checks/protection-floor.test.ts` | **2 files / 74 tests passed**（改报错文案后仍绿；断言只看 `deep import into src/core` 子串） |
| Gate 01 耗时（单次采样，含 tsx 启动） | 基线 1.98s → 加 tests 后 2.61s（约 +0.6s） |

## 三、风险逐条与判定

| 风险 | 证据 / 判定 |
|---|---|
| 改坏了产品行为 / 发布物 | **没有改任何 `src/`**；Gate 07 双端构建新鲜度仍绿（`lib/` 与 src 无差异）；只动测试与门禁语料，发布产物字节不受影响 |
| 扩大公开接口（为迁就测试新导出） | **没有**；26 个符号全部已在 `core/index.ts` 的 re-export 里，临时 TS 程序检查无 `TS2305`；迁移只是改路径 |
| 引入模块循环 | 早先 E3 全图（含 tests）只有 2 条纯 type-only 环，均在 core 内部（`roster/types.ts` ↔ `ifc/tool-policy.ts`）；core 对 `tests/` import 命中 0，测试→barrel 不会形成循环。value 图 0 环 |
| barrel 全量加载带来副作用 / 环境问题 | 22 个测试文件本来就 import barrel，这次只是把 7 个文件从深插改为同一入口；其中 `tests/client/growth-action-parity.spec.ts` 是 `happy-dom` 环境，也通过；全套 spec 1217 绿 |
| 名称冲突 / 类型不兼容 | `pnpm typecheck` 5 程序全过；`pnpm lint` 全仓 exit 0。改写后 `memory-boundaries` 有 4 条、`schema-sync` 有 2 条 `from '.../core/index.ts'` 的并行 import；lint 不报，实现时可顺手合并 |
| Gate 01 误伤 fixture 字符串 | 227 个测试文件（含 `v2-gates.test.ts` 里内嵌的深插代码字符串样本）模拟扫描只得 11 条真 import；fixture 字符串没有被 `preProcessFile` 当 import |
| Gate 01 漏检 | 函数本体没变（仍用 TS `preProcessFile`，含字面量动态 import/require）；新增的只是 tests 语料。Pass→Fail→Pass 已实测；已有 host/client 负例仍绿 |
| 文档契约冲突 | 6 处现态文档同步提到测试；`pnpm verify` 17/17（Gate 13 链接、Gate 16 owner 等全过） |
| 门禁耗时 | Gate 01 单次约 +0.63s（1.98→2.61，含启动噪声）；可接受。全量 verify 无退化信号 |
| 范围悄悄扩张 | **只把 `tests/**` 纳入**。`checks/**`、`tools/**`、`probes/**` 仍允许深插（3 个文件 5 条：`architecture-boundary.ts`、`composition.ts`、`gen-customization-atlas.ts`）；若强行纳入，`brain/snapshot-defaults.ts` 的常量目前**不在** core barrel 里，必须扩大公开面才做得到 → 判定不做。工具/探针属仓库内省工具，不属「测试是接口面」这条规则 |

**没有跑的**：没有单独跑 `pnpm build`（未改 src，Gate 07 已用 scratch 构建比对确认新鲜）、没有单跑 `pnpm dup`、没有跑浏览器 e2e / live（它们不消费这些测试 import；本次没改产品代码）。若真的要落地，仍按仓库流程跑一遍 `pnpm check` 作为收尾地板。

## 四、裁决前最后判断

1. **技术上高置信**：改动 15 个文件、无源码/公开面/构建/数据迁移；全量 spec 1217、typecheck、全仓 lint、verify 17/17 均通过；Gate 01 真红→真绿；回退成本为零。
2. **唯一未决是规则本身**：是否要「测试也只能走 core 的公开 barrel」这条纪律。若接受这条规矩，P1 可以直接 promote 为 `待落地`（本卡即可转），无需再设计；若不接受这条规矩，则不借，保持现状（M1 的 P2 已列）。
3. 可信度不是 100% 的部分：我没有做浏览器/真实模型 lane（与测试 import 无关）；`checks`/`tools` 的深插按上面理由不纳入；门禁耗时只做了一次采样。以上均已列明。
