---
status: 已结
opened: 2026-12-07
---

# 重构：[3/3 · Phase 3] 迁移 80 份维护脚本与 17 份 `.mjs` 测试至 TS + `tsx`/Vitest、退役 `.d.mts` 并核销过渡例外

> 立卡：2026-12-07 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent ｜ 可关闭：是
> 来源与授权：**本卡源自定性调研 [261207-typescript-alignment-with-vendor-dsh](../research/261207-typescript-alignment-with-vendor-dsh/README.md)（[原则与 ADR 核查](../research/261207-typescript-alignment-with-vendor-dsh/261207-dsh-ts-alignment-principles-and-adr-check.md)、[实盘语言审计](../research/261207-typescript-alignment-with-vendor-dsh/261207-assistant-language-audit.md)、[三卡重构路线图](../research/261207-typescript-alignment-with-vendor-dsh/261207-assistant-ts-refactoring-roadmap.md)）；经人类维护者授权按 Tier A 终局收敛方案三步收口执行。**
> **前置依赖**：**[ts-01](./261207-ts-01-oxlint-gates-and-product-cleanup.md)** 与 **[ts-02](./261207-ts-02-client-dual-face-tsx-and-css-modules.md)** 均已结归档（本卡为 Tier A 最终闭环收口）。
> 去向说明：按 [`notes/implemented/process/2026-11-30-note-intake-owner-first.md`](../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md) 默认 `none`（纯工程执行面收敛至既有 TS/Vitest/`tsx` 规则，不新建重复 Note；同步更新 `docs/policy.md`、`docs/guides/dev-loop.md`、`docs/testing.md`、`docs/reference/commands.md`、各层 `README.md` 与 `notes/implemented/process/2026-12-03-anti-drift-guardrails.md`）。

## 外部结果三要素

- **触发**：人类维护者点名授权执行 Tier A 终局收敛。
- **用户与维护者得到**：`checks/`（41）、`tools/`（24）、`probes/`（15）共 80 份维护脚本与 `tests/` 最后 17 份 `.mjs`（16 `tests/checks/*.test.mjs` + `tests/composition/built-esm.e2e.mjs`）全部收编入严格 TypeScript（`tsx` 运行脚本 + Vitest 4 全量测试），退役 2 份手工 `.d.mts` 声明垫片、消除脚本层 `18` 处 `jscpd` 克隆、退役过渡期 `tsconfig.scripts.strict.json` 并正式核销「过渡 #4 / 过渡 #5」，全仓机械守卫收紧为**仅存 3 项永久闭集例外**。
- **完成条件**：`pnpm check && pnpm lint && pnpm dup && pnpm probe:gates && pnpm cdp:journeys && pnpm release-smoke` 全绿，80 脚本 + 17 测试全部进入 `.ts` 与 `oxlint --type-aware` 零报错，`git -C vendor/dsh status --short` 为空。

---

## 当前情况与核心缺口（基线 `2e4dcc2` 实测）

1. **80 份维护脚本停留在 `.mjs` 且 82.5% 仍在宽松模式下运行**：
   - `checks/` **`41 .mjs`**（`10,760L`：`eval/` 8、`gates/` 12、`release/` 13、`test/` 4、`verify/` 4），仅 `7/41` 进 [`tsconfig.scripts.strict.json`](../../../tsconfig.scripts.strict.json)；
   - `tools/` **`24 .mjs`**（`5,165L`：`build/` 1、`dev/` 13、`maintenance/` 7、`release/` 3），仅 `3/24` 进严格脚本子集；外加永久例外 `tools/dev/dev-tab-diag/{index,client}.js`（Class C）与 4 个 `tools/dev/*.sh`（Class B）；
   - `probes/` **`15 .mjs`**（`8,072L`：`cdp/` 13、`diagnose/` 2），仅 `4/15` 进严格脚本子集；
   - 依赖两份手写类型垫片维持跨层调用：[`probes/diagnose/diagnose-core.d.mts`](../../../probes/diagnose/diagnose-core.d.mts)（`181L`）与 [`tools/dev/lib/dev-credentials.d.mts`](../../../tools/dev/lib/dev-credentials.d.mts)（`68L`）；
   - 根 [`package.json`](../../../package.json) 共有 **`43 / 47`** 条 scripts 通过 `node .../*.mjs` 调用；
   - 实测脚本层存在 **`18` 处 `jscpd` 精确克隆（`199L, 0.82%`）**：`checks/release/*-smoke.mjs` 占 `14` 处（公共 smoke 样板重复）、`probes/cdp/` 占 `2` 处（`frozen-journeys-core`↔`ux-walk-dirty-seed` 24L、`webui-shots` 9L）、`tools/dev/dev-probe-core.mjs` 占 `2` 处。
2. **`tests/` 残留最后 `17` 份 `.mjs` 后缀尾巴**：
   - `16` 份 `tests/checks/*.test.mjs` + `1` 份 [`tests/composition/built-esm.e2e.mjs`](../../../tests/composition/built-esm.e2e.mjs)（合计 `5,635L`），全部内部早已 `from 'vitest'`（0 份 `node:test`），唯独受 [`checks/test/lanes.mjs:291`](../../../checks/test/lanes.mjs#L291) 历史后缀约定滞留 `.mjs`。

---

## 已知与未决

- **ADR 三步核查结论**：
  - 严守 [`vendor/UPSTREAM.md`](../../../vendor/UPSTREAM.md)（零改动 `vendor/dsh/`）；
  - 严守 [`docs/testing.md` §四 & §五](../../../docs/testing.md#L74-L93) 与 `R8` Source/Artifact 边界：**[`tests/composition/built-esm.e2e.ts`](../../../tests/composition/built-esm.e2e.ts)（原 `.mjs`）虽自身改用 `.ts` 跑在 Vitest 中，其内部子进程必须继续用纯裸 `node --input-type=module -e ...`（显式置 `NODE_OPTIONS: ''`，禁用 `tsx` 和 Vitest alias）直接 `import()` `packages/dsh-smart-assistant/lib/*.js`**，确保永远抓得住被 `tsx` 掩盖的 `const enum` 擦除或裸 Node 导入崩溃；同理 `checks/release/*-smoke.ts` 子进程内部调用已装包/CLI 也保持裸 `node`；
  - 严守 [`docs/policy.md` Gate 6](../../../docs/policy.md#L14)（[`tsconfig.scripts.json`](../../../tsconfig.scripts.json) 绝不能声明非空 `exclude` 盲区）与 Gate 13（更新各目录 `README.md` 链接不能断链）。
- **已拍板关键细节**：
  - 分 **3A（`checks/` 41 + `tests/` 17）** 与 **3B（`tools/` 24 + `probes/` 15 + 核销例外）** 两步执行，保障裁决/测试控制面先全 TS 化并自举验证 3B；
  - 注意 [`checks/test/preload.ts`](../../../checks/test/preload.ts)（原 `.mjs`）作为 [`vitest.config.ts`](../../../vitest.config.ts#L141) `setupFiles`，在 Vitest 4 原生支持 TS setupFiles 下可直接迁为 `.ts` 并在全量跑器验证无回归。

---

## 详细实施步骤与细则

### Step 1 · Phase 3A（1/2）：迁移 `checks/` `41` 份控制面脚本至 `.ts` + `tsx`（清 14 处 Release 克隆）
1. 按依赖底层→顶层迁移 `checks/` 41 文件为严格 `.ts`（遵守 `strict: true` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`）：
   - `checks/gates/`（12：`shared.ts`、`markdown.ts` 先行，再 `architecture-boundary`、`vendor-release`、`resolution`、`build-freshness`、`composition`、`safety-isolation`、`commit-safety`、`self-containment`、`docs-collab`、`notes` 及 `ts-01` 新加门禁）；
   - `checks/verify/`（4：`verify-checks.ts`、`run-gates.ts`、`run.ts`、`seal-notes-archive.ts`）；
   - `checks/test/`（4：`lanes.ts`、`home.ts`、`preload.ts`、`run.ts`）；
   - `checks/eval/`（8：`lib/*` 7 + `run.ts` 1；**注意绝不因 `lib/` 目录名被 `oxlint`/`jscpd` 跳过**）；
   - `checks/release/`（13）：抽取共用辅助 `checks/release/smoke-helpers.ts`（统一临时 home 准备、pack/install 包装与断言 helper），**一次性清零 `checks/release/*-smoke` 的 14 处 `jscpd` 克隆**；确保所有验证安装态包的子进程仍以纯 `node` 跑被测产物。
2. 同步更新 [`package.json`](../../../package.json) 中 `checks/` 相关 scripts 为 `tsx ...` 或 `node --import tsx/esm ...`（若脚本不需 `@deepseek-ai/*` 源码映射则直接 `tsx <path>.ts`；如需 `tsconfig.tsx.json` 映射则保留 `TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm ...`），同步更新 `checks/**/README.md` 与 `checks/gates/composition.ts` 等引用路径。
3. 本步完成后立即运行 `pnpm verify && pnpm test:checks && pnpm release-smoke` 完成控制面自举。

### Step 2 · Phase 3A（2/2）：迁移 `tests/` 剩余 `17` 份 `.mjs` 至 `.ts` 并收紧 `checks` 车道
1. 将 `16` 份 `tests/checks/*.test.mjs` 全部迁为 `tests/checks/*.test.ts`（同步把内部对 `checks/`/`tools/`/`probes/` 的导入更新并补充强类型断言，去掉多余 JSDoc 强转）。
2. 将 [`tests/composition/built-esm.e2e.mjs`](../../../tests/composition/built-esm.e2e.mjs) 迁为 `tests/composition/built-esm.e2e.ts`：**关键不变量检查**——保持内层 `runBareNode()` 使用 `spawnSync(process.execPath, ['--input-type=module', '-e', ...], { env: { ...process.env, NODE_OPTIONS: '' } })`，零 `tsx`、零 Vitest alias，继续作裸 Node ESM 真出口守卫。
3. 在 `checks/test/lanes.ts`（原 `lanes.mjs`）把 `checks` 车道后缀收紧为唯一 `.test.ts`（`misdeclaration` 中 `checks` 必须 `.test.ts`），同步更新 [`vitest.config.ts`](../../../vitest.config.ts#L130-L134) `include` 为仅 `.ts`/`.tsx`（如 `tests/**/*.spec.{ts,tsx}`、`tests/**/*.e2e.ts`、`tests/**/*.test.ts`），更新 `tests/checks/test-runner.test.ts` 与 [`tests/README.md`](../../../tests/README.md)。

### Step 3 · Phase 3B（1/2）：迁移 `tools/` `24` 份脚本至 `.ts` 并保留永久例外
1. 迁移 `tools/` 下 `24` 份 `.mjs`（`tools/build/` 1、`tools/dev/` 13、`tools/maintenance/` 7、`tools/release/` 3）：
   - 迁移 [`tools/dev/lib/dev-credentials.ts`](../../../tools/dev/lib/dev-credentials.ts) 为 `.ts`，**彻底删除手工垫片 `tools/dev/lib/dev-credentials.d.mts`**（`68L`），全部消费者（`checks/eval/`、`tests/live/`、`tests/host/`、`tests/checks/`）直接导入真实 `.ts`；
   - 迁移 `tools/dev/dev-probe-core.mjs` 为 `.ts` 并抽出公共 helper **消除自身 `2` 处 `jscpd` 克隆**；
   - 迁移 `tools/maintenance/install-hooks.mjs` 为 `.ts`，同步更新其内部渲染的 `.git/hooks/pre-push`（`node --import tsx/esm tools/maintenance/install-hooks.ts --advise-stdin`）与 `pre-commit`，并在全仓改名后重跑 `pnpm install-hooks -- --install` 验证；
   - 更新 4 个永久 Class B Shell 脚手架 [`tools/dev/{env,prepare,setup,start}.sh`](../../../tools/dev/) 中的 `node .../xxx.mjs` 为 `tsx` / `node --import tsx/esm .../xxx.ts`（实测 `bash tools/dev/prepare.sh` 链路与 `pnpm dsh --profile dev --dump-config` 真实启动）；
   - **明确不动永久例外**：`tools/dev/dev-tab-diag/{index,client}.js`（Class C 跨仓零构建插件）与 `tools/dev/*.sh`（Class B）。

### Step 4 · Phase 3B（2/2）：迁移 `probes/` `15` 份探针至 `.ts` 并退役 `diagnose-core.d.mts`
1. 迁移 `probes/diagnose/` `2` 份文件为 `.ts`，**彻底删除手工垫片 `probes/diagnose/diagnose-core.d.mts`**（`181L`）；核对 Gate 2 `protocolConstantSyncProblems`（[`architecture-boundary.ts`](../../../checks/gates/architecture-boundary.ts#L246)）与 [`tests/host/session-diagnose.spec.ts`](../../../tests/host/session-diagnose.spec.ts) 对 `diagnose-core.ts` 正常解析。
2. 迁移 `probes/cdp/` `13` 份文件为 `.ts`：
   - 抽出公共 CDP 页面/会话辅助，**消除 `frozen-journeys-core` ↔ `ux-walk-dirty-seed`（24L）与 `webui-shots`（9L）全部 2 处克隆**；
   - 验证 [`probes/cdp/prefix-proxy.ts`](../../../probes/cdp/prefix-proxy.ts)、[`probes/cdp/webui-frozen-journeys.ts`](../../../probes/cdp/webui-frozen-journeys.ts) 与 [`probes/cdp/webui-ux-walk.ts`](../../../probes/cdp/webui-ux-walk.ts) 在 `tsx` 下完整跑通 J1–J12 与 5 视口几何walk。

### Step 5 · 统一全严格 [`tsconfig.scripts.json`](../../../tsconfig.scripts.json)、全开脚本 `oxlint` & `jscpd`
1. 将 [`tsconfig.scripts.json`](../../../tsconfig.scripts.json) 合并升级为与 `tsconfig.base.json` 同等级的 `strict: true` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`（仅保留对 `packages/dsh-smart-assistant/bootstrap.mjs` 永久 Class C 例外的精准 `allowJs`/`checkJs` 兜底，且绝不声明 `exclude`），**正式退役删除 `tsconfig.scripts.strict.json`**，同步更新根 `package.json` `typecheck` 脚本与 Gate 6 [`docs/policy.md`](../../../docs/policy.md)。
2. 扩展根 `.oxlintrc.json` 与 `.jscpd.json` 覆盖 `checks/**/*.{ts,tsx}`、`tools/**/*.{ts,tsx}`、`probes/**/*.{ts,tsx}`，清空 `18` 处脚本克隆（全仓 `jscpd` **`0` 克隆**），并用 `oxlint --prune` / 更新 [`unknown-casts.baseline.json`](../../../checks/gates/unknown-casts.baseline.json) 尽量压低 `as unknown` 基线（只减不增）。
3. 全局搜索确认根 [`package.json`](../../../package.json) 全部 43 条旧 `.mjs` scripts、[`docs/`](../../../docs/README.md)（重点 `docs/policy.md`、`docs/testing.md`、`docs/reference/commands.md`）、[`checks/README.md`](../../../checks/README.md)、[`tools/README.md`](../../../tools/README.md)、[`probes/README.md`](../../../probes/README.md)、[`tests/README.md`](../../../tests/README.md) 与 `.agents/skills/*/SKILL.md` 中的旧 `.mjs` 路径引用全部切至新 `.ts`（防止 Gate 13 反引号路径检查红灯）。

### Step 6 · 核销 2 项过渡例外 + 永久闭集锁定 + 终局回归
1. 从 `ts-01` 建立的语言纪律守卫中**正式删除「过渡 #4（17 份 `.mjs` 测试）」与「过渡 #5（80 份 `.mjs` 脚本）」白名单**，机械守卫收紧为**全仓仅容许 3 项永久闭集例外**：
   - `packages/dsh-smart-assistant/bootstrap.mjs`（永久 Class C）
   - `tools/dev/dev-tab-diag/index.js` & `tools/dev/dev-tab-diag/client.js`（永久 Class C）
   - `tools/dev/{env,prepare,setup,start}.sh`（永久 Class B）
2. 在 `tests/checks/v2-gates.test.ts` 运行负例测试：在 `checks/`、`tools/`、`probes/`、`tests/`、`packages/` 下各自临时放入一份虚构 `.mjs`/`.js` 文件，证实语言纪律守卫全部红灯阻断，移除后全绿。
3. 执行终局全链验收（含 `hooks`、CDP 旅程与发包烟测）：
   ```sh
   pnpm install-hooks -- --install
   pnpm check && pnpm lint && pnpm dup && pnpm probe:gates && pnpm cdp:journeys && pnpm release-smoke
   git -C vendor/dsh status --short
   ```

---

## 方案与取舍

- **为什么将 80 脚本 + 17 测试放到第 3 张卡集中收口，而不在 `ts-01` 一次迁完？**
  `package.json` 有 43 条脚本入口、`tools/dev/*.sh` 与 `.git/hooks/` 均有路径调用，还有 2 份 `.d.mts` 和 18 处克隆；拆进本卡分 3A（控制面自举）→ 3B（工具/探针收敛）推进，既不影响 `ts-01` 立刻止血零新增 `.mjs`，又能让改完的 `checks/` 在 3B 期间立即保护 `tools/`/`probes/` 迁移。
- **为什么 `bootstrap.mjs` 与 `dev-tab-diag/*.js` 坚决保留在永久例外而不迁 TS？**
  `bootstrap.mjs` 随 `_dist/` 独立拷贝给无本仓 `node_modules`/`tsx` 的终端用户运行，Node 24 运行时边界下必须零依赖可直跑；`dev-tab-diag` 跨多个 DSH 仓以 `--patch` 直接挂载源码生效；两者符合 `vendor/dsh` Class C 物理定义。
- **为什么仍不引入 `pnpm test:coverage` 逐文件 100% 门槛？**
  遵守本仓 [`2026-11-29` 否决 Note](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 与 [`docs/testing.md` §八](../../../docs/testing.md#L119)（保持只出报告不设 KPI）。

---

## 验收标准

| 编号 | Behavior | Class | Input/state | Pass/fail signal | Negative/recovery | Evidence owner | Human judgment |
|---|---|---|---|---|---|---|---|
| **AC1** | `checks/` 41 脚本全迁 `.ts` + `tsx` 与 `release` 14 克隆清零 | Deterministic logic + Orchestration | `checks/{gates,verify,test,eval,release}/**` | 全部 41 文件迁为 `.ts` 且 `pnpm verify`、`pnpm release-smoke`、`pnpm eval -- --mode replay` 绿灯；`checks/` `jscpd` = 0 克隆 | 故意触发 1 条门禁或破坏 `release-smoke` 产物，新 TS 控制面真实报错（非 `0` 空跑） | `pnpm verify` · `pnpm test:checks` · `pnpm release-smoke` | none |
| **AC2** | `tests/` 17 份 `.mjs` 全迁 `.ts` 且裸 Node ESM 烟测不借助 `tsx` | Deterministic logic + Orchestration | `tests/checks/*.test.ts`、`tests/composition/built-esm.e2e.ts` | `checks` 车道仅 `.test.ts`；`vitest.config.ts` 无 `.mjs`；`pnpm test:e2e` 内 `runBareNode` 零 `tsx` 直接加载 `lib/{index,roster}.js` 通过 | 负控：`tests/checks/x.test.mjs` 被 `lanes` 拦截；`built-esm.e2e.ts` 内 `import()` 假含 `default` 导出模块必红 | `tests/checks/test-runner.test.ts` · `pnpm test` | none |
| **AC3** | `tools/` 24 与 `probes/` 15 全迁 `.ts`、2 份 `.d.mts` 退役、4 处克隆清零 | Deterministic logic + Orchestration | `tools/**`、`probes/**`、`tools/dev/*.sh` | `diagnose-core.d.mts` 与 `dev-credentials.d.mts` 已删除；`tools/dev/*.sh` 与 `install-hooks.ts` 正常跑通；`probes/cdp` + `tools` `jscpd` = 0 克隆 | 运行 `pnpm dsh --profile dev --dump-config`、`pnpm diagnose`、`pnpm cdp:journeys` 真进程验证无缺文件/路径错 | `pnpm cdp:journeys` · `pnpm walk:dirty` · `tests/checks/install-hooks.test.ts` | none |
| **AC4** | `tsconfig.scripts.json` 全严格合一与全仓 `oxlint` / `jscpd` 0 报错 | Deterministic logic | `tsconfig.scripts.json`、`.oxlintrc.json`、`.jscpd.json` | `tsconfig.scripts.strict.json` 已退役；`pnpm typecheck`、`pnpm lint`、`pnpm dup` 全绿且覆盖 `checks/`、`tools/`、`probes/`、`tests/` | 在 `checks/` 或 `probes/` 引入隐式 `any` 或 6 行克隆，`pnpm typecheck`/`pnpm dup` 必红 | `pnpm typecheck && pnpm lint && pnpm dup` | none |
| **AC5** | 核销 2 项过渡例外，全仓机械锁死仅 3 项永久闭集 | Deterministic logic | 语言纪律守卫、全仓目录 | 守卫清单仅剩 `bootstrap.mjs`、`dev-tab-diag/{index,client}.js`、`tools/dev/*.sh` | 负控：在 `checks/`、`tools/`、`probes/`、`tests/`、`packages/` 放入任意新 `.mjs`/`.js` 均在 `v2-gates.test.ts` 红灯阻断 | `tests/checks/v2-gates.test.ts` · `pnpm verify` | none |
| **AC6** | 全链文档引用、Script 入口与 Tier A 闭环总验证 | Orchestration | `package.json`、`docs/`、各层 `README.md`、`vendor/dsh` | Gate 13 反引号路径 0 断链；`pnpm check && pnpm lint && pnpm dup && pnpm probe:gates && pnpm cdp:journeys && pnpm release-smoke` 全绿；`vendor/dsh` 零改动 | `docs/` 仍写旧 `.mjs` 路径时 Gate 13 当场报错 | `pnpm check` · `pnpm probe:gates` | none |

---

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 3A 控制面 `checks/` 41 文件迁 `.ts`** | Step 1：`gates`/`verify`/`test`/`eval`/`release` 迁 `.ts`，抽 `smoke-helpers.ts` 清 14 克隆，跑通自举 | 已验收 | `checks/` 41 文件全迁 Node-24 可擦除 `.ts`；抽取 `checks/release/smoke-helpers.ts` 清零 14 处 Release 克隆；`pnpm verify`（17/17）· `pnpm test:checks` · `pnpm release-smoke` 通过 |
| **S2 · 3A 最后 17 份 `.mjs` 测试迁 `.ts`** | Step 2：`tests/checks/*.test.ts` + `built-esm.e2e.ts`（保裸 `node`）+ `lanes`/`vitest.config.ts` 收紧 | 已验收 | 16 份 `tests/checks/*.test.ts` + `tests/composition/built-esm.e2e.ts`（`runBareNode` 保持零 `tsx` 纯 `node` 导入 `lib/*.js`）迁移完成；`lanes.ts` & `vitest.config.ts` 收紧为零 `.mjs` |
| **S3 · 3B `tools/` 24 文件迁 `.ts` & 退役 `dev-credentials.d.mts`** | Step 3：`tools/` 全迁 `.ts`、更新 4 `.sh` 与 `install-hooks.ts`、清 2 克隆 | 已验收 | `tools/` 24 份迁 `.ts`（删除 `tools/dev/lib/dev-credentials.d.mts`），仅保留永久 Class B 4 `.sh` + Class C `dev-tab-diag/*.js`；清除 2 处 `jscpd` 克隆；`bash tools/dev/prepare.sh`、`pnpm dsh --profile dev --dump-config`、`install-hooks` 与 `dev-probe-core` 自检通过 |
| **S4 · 3B `probes/` 15 文件迁 `.ts` & 退役 `diagnose-core.d.mts`** | Step 4：`probes/{cdp,diagnose}` 迁 `.ts`、清 2 克隆、CDP 旅程绿灯 | 已验收 | `probes/` 15 份迁 `.ts`（删除 `probes/diagnose/diagnose-core.d.mts`）；抽出 `stageIsolatedDevProfile` 与 `printBrowserDiagnostics` 清零 `probes` `jscpd`；`pnpm verify`（17/17）、`node probes/diagnose/diagnose-probe.ts --help`、`pnpm cdp:journeys`（12/12）与 `pnpm walk:dirty`（全视图+5 视口）绿灯 |
| **S5 · 全严格合一、核销过渡例外与 Tier A 闭环验收** | Step 5–6：退役 `tsconfig.scripts.strict.json`、全仓 `oxlint`/`dup` 归零、仅留 3 永久例外 + 文档/终局全链绿灯 | 已验收 | 合一严格 `tsconfig.scripts.json` + Solution Root `tsconfig.json` `references`（退役 `tsconfig.scripts.strict.json`）并消除 284 lint / 1 跨文件克隆；删除 `legacy-mjs-allowlist.json`，`PERMANENT_NON_TS_ALLOWLIST` 锁死 3 组永久 Class B/C 例外（`v2-gates.test.ts` 36/36 全绿）；`pnpm build`、`pnpm typecheck`、`pnpm lint`（0 错）、`pnpm dup`（183 文件 0 克隆）、`pnpm verify`（17/17）、`pnpm probe:gates`（18/18）、`pnpm check:ui`（`cdp:journeys` 12/12 + `walk:dirty` 5+1 视口/暗色/en）、`release-smoke`、`bootstrap-guards-smoke` 与 `eval --mode replay`（31/31 `pass^3=1.000`）全绿（注：并发全跑 `pnpm test` 曾有 3 例高 CPU 负载超时，3 文件 49/49 独立全绿且已为 `v2-gates.test.ts` 补 `60_000` 超时；提交前 clean 树复跑完整 `pnpm check`）；`vendor/dsh` 洁净、仅 `bootstrap.mjs` 加 JSDoc/guard，产品 `src/` 零改动 |

---

## 阶段收口 Note 体检（Rule 11）

- **全仓阶段收口体检（2026-12-08）**：清点全部 `25` 篇活跃 Note（`20` 篇 `implemented/` + `5` 篇 `rejected/`）：就地更新 `9` 篇路径/严格度事实（S4 同步 8 篇 `notes/implemented/` 探针/测试后缀引用 + S5b 就地更新 [`notes/implemented/process/2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) 第 29 行），**保留 25 / 删除 0 / 归档 0**；`pnpm verify` Gate 16 全绿。

---

## 关闭条件

全部 AC1–AC6 实测全绿、全部切片台账行翻为 `已验收`、确认研究题 [261207-typescript-alignment-with-vendor-dsh](../research/261207-typescript-alignment-with-vendor-dsh/README.md) 再无其他活跃消费者后，已同步翻 `可关闭：是` 与 `status: 已结` 并 `git mv` 双归档入 `_archive/settled_issues/` 与 `_archive/research/`。
