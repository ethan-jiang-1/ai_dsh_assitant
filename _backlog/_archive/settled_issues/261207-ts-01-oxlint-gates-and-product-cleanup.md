---
status: 已结
opened: 2026-12-07
settled: 2026-12-07
---

# 重构：[1/3 · Phase 0+1] 搭建对齐 `vendor/dsh` 的 Oxlint/jscpd/pre-commit 基座、6 项结构守卫与产品包清债

> 立卡：2026-12-07 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent ｜ 可关闭：是 ｜ 结案：2026-12-07
> 来源与授权：**本卡源自定性调研 [261207-typescript-alignment-with-vendor-dsh](../../research/261207-typescript-alignment-with-vendor-dsh/README.md)（[原则与 ADR 核查](../../research/261207-typescript-alignment-with-vendor-dsh/261207-dsh-ts-alignment-principles-and-adr-check.md)、[实盘语言审计](../../research/261207-typescript-alignment-with-vendor-dsh/261207-assistant-language-audit.md)、[三卡重构路线图](../../research/261207-typescript-alignment-with-vendor-dsh/261207-assistant-ts-refactoring-roadmap.md)）；由维护者授权按 `## 切片台账` 执行并全量收口验收。**
> 持久化去向：按 [`notes/AGENTS.md`](../../../notes/AGENTS.md) 默认 `none`（不新建重复 Note，[`2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) 为既定守卫决策 owner），现行门禁与命令文档已就地更新至 [`docs/policy.md`](../../../docs/policy.md)、[`docs/reference/commands.md`](../../../docs/reference/commands.md)、[`checks/gates/README.md`](../../../checks/gates/README.md) 与 [`tools/maintenance/README.md`](../../../tools/maintenance/README.md)。

## 外部结果三要素

- **触发**：人类维护者点名授权执行本卡（可单独止步于本卡拿 ~80% Tier A 工程红利，或继续解锁下游 [ts-02](../../issues/261207-ts-02-client-dual-face-tsx-and-css-modules.md) 与 [ts-03](../../issues/261207-ts-03-scripts-and-checks-ts-convergence.md)）。
- **用户与维护者得到**：一套与 [`vendor/dsh`](../../../vendor/UPSTREAM.md)（`dsh-v0.2.2-rc.5`）同口径的高速类型感知 Lint（`oxlint` + `oxlint-tsgolint` + `sonarjs` + `@stylistic`）与克隆检测（`jscpd`）、秒级 `pre-commit` 拦截、阻断全仓新增 `.mjs` 与结构回潮的 6 项机械守卫，以及完成全部产品包与 TS 测试（`163` 个 `.ts` 文件：`cabinet-core` + `host` + `client` + `tests/**/*.spec.ts`）零告警/零克隆/极简入口的洁净基线——且**零产品外部 UI/行为变化、零 `vendor/dsh/` 改动**。
- **完成条件**：`pnpm typecheck && pnpm lint && pnpm dup && pnpm test && pnpm verify && pnpm probe:gates && pnpm cdp:journeys` 全部绿灯，6 项新守卫在 `tests/checks/v2-gates.test.mjs` 全部走过「先红后绿」负例证明，`git -C vendor/dsh status --short` 为空。

---

## 当前情况与核心缺口（基线 `2e4dcc2` 实测）

1. **产品包已是 100% 严格 TS，但处于 `oxlint` / `jscpd` 真空中**：
   - `packages/cabinet-core/src`（51 `.ts`, `13,317L`）+ `packages/dsh-smart-assistant/src`（Host/入口 26 `.ts`, `12,557L` + Client 26 `.ts`, `7,438L`）共 103 个 TS 文件，实测跑 [`vendor/dsh/.oxlintrc.json`](../../../vendor/dsh/.oxlintrc.json) 同款配置仅耗时 **`1.85s`**，直接命中 **`1,749` 条诊断**（`789` 可 `--fix` 的 `@stylistic`、`253` `@stylistic/max-len > 140`、`7` `sonarjs`、`700` `typescript`/core）：
     - 其中直接揪出 **`31` 处 `typescript/no-deprecated`**（30 处 Host 对上游 [`session/src/index.ts`](../../../vendor/dsh/packages/core/session/src/index.ts#L772-L779) 已弃用 `ownEvents()`/`snapshotEvents()` 的调用 + 1 处 `src/host/ifc-hooks.ts` Node `dns.lookup` 的 `verbatim`）、**`1` 处真冗余分支**（[`packages/dsh-smart-assistant/src/client/matter-cards.ts:223`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L223) `kind === 'dispatched' ? 'running' : 'running'`）、`16` 处 `require-await`、`8` 处 `host` + `8` 处 `client` `no-unsafe-member-access`、`6` 处 `use-unknown-in-catch-callback-variable`；
   - 实测 `jscpd`（`60 tokens / 6 lines / mild`）命中产品包 **`25` 处精确克隆（`254L, 0.77%`）**：`cabinet-core` `9` 处、`host` `16` 处、`client` `0` 处。
2. **根 [`tsconfig.json`](../../../tsconfig.json) 缺少 `"references"` 导致 `tests/` type-aware lint 失明**：
   - 实测 `oxlint --type-aware tests/` 时，因为根 `tsconfig.json` 写了 `"include": []` 且未列出 `"references"`，`tsgolint` 按文件向上找不到 [`tsconfig.test.json`](../../../tsconfig.test.json)，把测试内的被测符号全判为 `error` 型而误报 `7,816` 条 `no-unsafe-*`。
3. **缺少 6 项上游核心结构守卫与「零新增 `.mjs`」停血线**：
   - [`src/index.ts`](../../../packages/dsh-smart-assistant/src/index.ts#L41-L61) 除 `{ name, inject, Config, apply, CabinetHostService }` 外多导出 17 个内部钩子/常量；[`src/roster.ts`](../../../packages/dsh-smart-assistant/src/roster.ts#L14-L15) 多导出 `registerCabinetRoutes`；[`src/client/index.ts`](../../../packages/dsh-smart-assistant/src/client/index.ts#L81) 多导出零消费者 `readerPrimitives`；全仓唯一消费者仅 [`tests/host/observability.spec.ts:17`](../../../tests/host/observability.spec.ts#L17)；
   - 全仓有 `105` 处 `as unknown` / `<unknown>`（产品包 47 + 测试 58），缺防增棘轮；
   - Client 以 `chrome/` 为共享契约层时仅 `3` 条跨域边（`home/source-linked-reader.ts:5` → `../hub/markdown-safe`，`reader-tab.ts:8-9` → `./home/*`），可当场清零并封死；
   - 缺 `verify-node-next-types`（已实测外部 `NodeNext` 消费 `lib/{index,roster}.d.ts` 通过）与 `verify-export-jsdoc`（`restrictedPackages` 口径）；
   - 缺机械阻断新增 `.mjs` 的语言纪律闭集守卫，且既有 [`checks/verify/run.mjs`](../../../checks/verify/run.mjs)（`:143, :196, :258-259`）与 [`checks/test/lanes.mjs`](../../../checks/test/lanes.mjs#L291) 存在 `.mjs` 硬编码盲区。
4. **`devDependencies` 局部缺口 + 只有 `pre-push` 缺 `pre-commit`**：根 `package.json` 缺 `oxlint`、`oxlint-tsgolint`、`eslint-plugin-sonarjs`、`@stylistic/eslint-plugin`、`jscpd`；[`vitest.config.ts`](../../../vitest.config.ts) 缺 `--no-webstorage`；[`tools/maintenance/install-hooks.mjs`](../../../tools/maintenance/install-hooks.mjs) 尚未管理 `pre-commit` staged lint。

---

## 已知与未决

- **ADR 三步核查结论（全部已核实，见 [原则与 ADR 核查](../../research/261207-typescript-alignment-with-vendor-dsh/261207-dsh-ts-alignment-principles-and-adr-check.md) §三）**：
  - 严守 [`vendor/UPSTREAM.md`](../../../vendor/UPSTREAM.md)（零改 `vendor/dsh/`）、[`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)（**拒 Tier B 覆盖率 KPI、禁 retry**）、[`notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md) 与 [`docs/policy.md` §二.5](../../../docs/policy.md#L34)（**不增脱离运行时的纯文档/词数元门禁**）、[`notes/implemented/process/2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)（新结构守卫折入既有 16 条门禁分组并在 `checks/verify/verify-checks.mjs` 接线）、[`notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md`](../../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)（全部新依赖只进根 `devDependencies`）。
- **已拍板关键细节**：
  - `src/client/` 迁 `.tsx` + `*.module.css` + 双编译面故意**不塞入本卡**，由 [ts-02](../../issues/261207-ts-02-client-dual-face-tsx-and-css-modules.md) 独立承担，但本卡先帮 Client 清掉 `oxlint` 告警、冗余分支、`max-len > 140` 与 3 条跨域边，并顺手让 `verify-client-domain-graph` 将 `chrome/` 识别为契约层（`ts-02` 再演进至 `contract/`）；
  - Host `30` 处 `ownEvents()`/`snapshotEvents()` 严格遵循上游 [`2026-09-09` Note](../../../vendor/dsh/.agents/notes/implemented/architecture/2026-09-09-deprecate-synchronous-session-event-reads.md)：先评估是否可安全改为基于投影/增量流，确需暂保留的既有调用点加行级 `// oxlint-disable-next-line typescript/no-deprecated -- existing reader deferred per 2026-09-09 DSH policy`，绝不关全仓 `no-deprecated`；
  - `pnpm` 锁文件与运行期依赖：`packages/dsh-smart-assistant/package.json` `dependencies` 保持仅 `"yaml": "^2.8.1"`。
- **未决项**：无（本卡已全部验收结案，可继续推进下游 `ts-02` / `ts-03`）。

---

## 详细实施步骤与细则

### Step 1 · 对齐根 [`package.json`](../../../package.json) 与子包 `devDependencies`
1. 在根 `package.json` `devDependencies` 按 [`vendor/dsh/package.json`](../../../vendor/dsh/package.json) 对齐版本补充：
   - `"oxlint": "1.81.0"`
   - `"oxlint-tsgolint": "7.0.2001"`
   - `"eslint-plugin-sonarjs": "^4.2.0"`
   - `"@stylistic/eslint-plugin": "^5.10.0"`
   - `"jscpd": "^5.1.2"`
   - 将根 `vitest` 从 `^4.1.8` 对齐至 `^4.1.11`（与子包 `@vitest/coverage-v8: "4.1.11"` 及 `vendor/dsh` 一致），并把 `tsdown`、`@vitest/coverage-v8`、`@types/react`、`@types/react-dom` 同步补齐到根（或保留子包 `build` 所需并确保版本号完全一致，防止双包/双实例漂移）。
2. 在根 `package.json` `scripts` 新增：
   - `"lint": "oxlint --type-aware --disable-nested-config ."`（加 `--disable-nested-config` 避免 `oxlint` 扫描只读 `vendor/dsh/.oxlintrc.json`）
   - `"lint:fix": "oxlint --type-aware --disable-nested-config --fix ."`
   - `"lint:staged": "oxlint --config .oxlintrc.staged.json --disable-nested-config --no-error-on-unmatched-pattern"`
   - `"dup": "jscpd --config .jscpd.json packages"`
3. 核验 `packages/dsh-smart-assistant/package.json` `dependencies` 仅保留 `"yaml": "^2.8.1"`、`packages/cabinet-core/package.json` 零 `@deepseek-ai/*` 依赖、且 `pnpm install` 不修改 `vendor/dsh`。

### Step 2 · 改造根 [`tsconfig.json`](../../../tsconfig.json) Solution Root 与补齐 [`vitest.config.ts`](../../../vitest.config.ts)
1. 改造根 `tsconfig.json`：保留 `"extends": "./tsconfig.base.json"` 与 `"files": []`（不自己编译文件），增补 `"references"` 指向 `packages/cabinet-core/tsconfig.json`、`packages/dsh-smart-assistant/tsconfig.json`、`tsconfig.test.json`、`tsconfig.scripts.json`、`tsconfig.scripts.strict.json`（并为 `tests/tsconfig.json` 提供继承 `../tsconfig.test.json` 的轻量指针），使 `oxlint --type-aware` 在不手动传 `--tsconfig` 时能自动解析 `tests/**/*.ts` 的真实程序上下文，**彻底消灭 7,816 条假 `error` 型误报**。
2. 检查 [`checks/gates/resolution.mjs`](../../../checks/gates/resolution.mjs)（Gate 6）与根 `pnpm typecheck`：确保 `pnpm typecheck` 仍逐一检查各子配置且零破坏既有 `--noEmit` 契约（禁止用 `tsc -p tsconfig.json` 静默空跑）。
3. 更新 [`vitest.config.ts`](../../../vitest.config.ts)：在 `test` 下显式补齐 `execArgv: ['--no-webstorage']`（对齐 `vendor/dsh/vitest.config.ts`，防止 Node 24 原生 WebStorage 污染 DOM 环境），保持 `pool: 'forks'`、React 单实例 alias 与 `coverage` 仅报告不设阈值。

### Step 3 · 落地 `.oxlintrc.json`、`.oxlintrc.staged.json` 与 `.jscpd.json`
1. 创建根 `.oxlintrc.json`（100% 镜像 [`vendor/dsh/.oxlintrc.json`](../../../vendor/dsh/.oxlintrc.json) 口径）：
   - `categories: { correctness: "off" }`，`options: { reportUnusedDisableDirectives: "warn", typeAware: true }`，`env: { builtin: true }`；
   - **`ignorePatterns` 硬规则**：**必须精确写 `"packages/dsh-smart-assistant/lib/**"`，绝对禁止写 `"**/lib/**"`**（避免静默跳过 `packages/cabinet-core/src/lib/` 同类目录、[`checks/eval/lib/`](../../../checks/eval/lib/) 与 [`tools/dev/lib/`](../../../tools/dev/lib/)）；另忽略 `vendor/**`、`runtime/**`、`_dist/**`、`**/node_modules/**`、`**/*.js`、`**/*.mjs`、`**/*.config.ts`、`tests/fixtures/**`；
   - **Overrides 1 & 2（共享严格规则 + `src` 加强）**：覆写 `packages/*/src/**/*.{ts,tsx}`、`tests/**/*.{ts,tsx}`，开启全部 ~65 条 `typescript/*` 与 `no-restricted-properties`（禁 `crypto.randomUUID`）；
   - **Override 3（`tests/**/*.{ts,tsx}` 放宽）**：保留上游测试 5 条放宽（`no-non-null-assertion`、`no-unnecessary-condition`、`only-throw-error`、`require-await`、`restrict-template-expressions`），并将 `typescript/no-deprecated` `allow` 列表按本仓映射指向 `vendor/dsh/packages/core/session/src/index.ts` 的 `['snapshotEvents', 'eventAt', 'ownEvents']`；
   - **Overrides 4 & 5（`sonarjs` 8 条 + `@stylistic` 10 条含 `max-len: 140`）**：2 空格缩进、无分号、单引号、`comma-dangle: always-multiline`、`max-len: 140`（`ignoreUrls/ignoreStrings/ignoreTemplateLiterals: true`）。`tests/` 亦随卡全量清零。
2. 创建根 `.oxlintrc.staged.json`：`extends: ["./.oxlintrc.json"]`、`options: { typeAware: false }`，供 `pre-commit` 秒级放行。
3. 创建根 `.jscpd.json`（`minTokens: 60`、`minLines: 6`、`mode: "mild"`、`exitCode: 1`）。

### Step 4 · 扩展 [`tools/maintenance/install-hooks.mjs`](../../../tools/maintenance/install-hooks.mjs) 支持 `pre-commit` + `pre-push`
1. 保持既有 `pre-push` 不变；
2. 新增 `renderPreCommitHook()` 并在 `--install` / `--check` / `--uninstall` 时一并管理 `.git/hooks/pre-commit`（带同一 `MANAGED_HOOK_MARKER`，拒覆写第三方未托管 hook 除非 `--force`，尊重 `CABINET_SKIP_PRE_COMMIT_HOOK=1`，拦阻 `vendor/dsh` 变动与 `git diff --cached --check`，并在暂存 TS 上跑 staged `oxlint --config .oxlintrc.staged.json --disable-nested-config --fix`）；
3. 在 [`tests/checks/install-hooks.test.mjs`](../../../tests/checks/install-hooks.test.mjs) 补充 `pre-commit` 沙箱测试。

### Step 5 · 修补现有门禁与测试车道的 `.mjs` 硬编码盲区
1. [`checks/verify/run.mjs`](../../../checks/verify/run.mjs)：`probeFiles` 与 `dshHomeInheritanceProblems` 同时扫描 `.mjs`/`.ts`，`launcherText` 兼容 `dsh.ts` / `dsh.mjs`；
2. [`checks/test/lanes.mjs`](../../../checks/test/lanes.mjs)：`specs` 扩至 `['.spec.ts', '.spec.tsx', '.spec.mjs']`，`checks` 允许 `.test.mjs`/`.test.ts`，同步更新 [`tests/checks/test-runner.test.mjs`](../../../tests/checks/test-runner.test.mjs)。

### Step 6 · 实现并注册 6 项结构/语言/消费端机械守卫（先红后绿）

严格遵守 [`docs/policy.md` §二.5](../../../docs/policy.md#L34) 与 [`2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)，在 [`checks/gates/`](../../../checks/gates/README.md) 实现并在 [`checks/verify/verify-checks.mjs`](../../../checks/verify/verify-checks.mjs) + [`checks/verify/run.mjs`](../../../checks/verify/run.mjs) 接线：

1. `languageDisciplineProblems`（`checks/gates/resolution.mjs`，`checks/gates/legacy-mjs-allowlist.json` `99` 项双向闭集 + `3` 项永久例外）；
2. `pluginEntryExtraExportProblems`（`checks/gates/architecture-boundary.mjs`，`src/index.ts`、`src/roster.ts`、`src/client/index.ts` 零白名单）；
3. `unknownCastRatchetProblems`（`checks/gates/architecture-boundary.mjs`，[`checks/gates/unknown-casts.baseline.json`](../../../checks/gates/unknown-casts.baseline.json) AST 指纹棘轮）；
4. `clientDomainGraphProblems`（`checks/gates/architecture-boundary.mjs`，`chrome/` / `contract/` 契约层隔离，零白名单）；
5. `nodeNextTypesProblems`（`checks/gates/self-containment.mjs`，`lib/**/*.d.{ts,mts}` + 外部 `NodeNext` `tsc --noEmit`）；
6. `exportJsdocProblems`（`checks/gates/resolution.mjs`，公开导出 JSDoc 完备性）；
7. 在 [`tests/checks/v2-gates.test.mjs`](../../../tests/checks/v2-gates.test.mjs) 全部配正控+负控单测并跑通先红后绿。

### Step 7 · 产品包与测试全量清债（先格式 `style:`，后语义重构）
1. **Commit A（纯格式提交 + `.git-blame-ignore-revs`）**：`style(packages): apply vendor/dsh oxlint formatting and 140-col wrap`（`d9a8c9b`）写入根 `.git-blame-ignore-revs`；
2. **`cabinet-core` / `host` / `client` / `tests/` 清零**：消除产品包全部 `oxlint`、`jscpd`、`pluginEntryExtraExportProblems`、`clientDomainGraphProblems` 与 `tests/` 全部 `oxlint` 报错（`unknown-casts.baseline.json` 由初始 `62` 处净降至 `48` 处 / `25` 文件）。

### Step 8 · 现行文档入册与全链验证
1. 更新 [`docs/policy.md`](../../../docs/policy.md)、[`docs/reference/commands.md`](../../../docs/reference/commands.md)、[`checks/gates/README.md`](../../../checks/gates/README.md)、[`tools/maintenance/README.md`](../../../tools/maintenance/README.md)；
2. 全仓验收：`pnpm build && pnpm typecheck && pnpm lint && pnpm dup && pnpm test && pnpm verify && pnpm probe:gates && pnpm cdp:journeys` 与 `git -C vendor/dsh status --short` 为空。

---

## 方案与取舍

- **为什么合并“基座 + 6 守卫 + 产品包 103 文件清债”为一卡，而不只建配置文件？**
  如果不当场把产品包告警、克隆、多余入口导出与 3 条 Client 跨域边清掉，就不得不在配置与守卫里留下一大堆豁免白名单，制造二次债务；一次性清零（并将 `tests/` 同步纳管）后，全仓 `pnpm lint` 与 `pnpm dup` 直接无白名单 0 告警落地。
- **为什么暂不把 Client `26 .ts -> .tsx + *.module.css` 放进本卡？**
  剥离为 [ts-02](../../issues/261207-ts-02-client-dual-face-tsx-and-css-modules.md) 独立承担，本卡可在零 UI/构建管线爆破下率先上线工程基座与停血守卫。
- **为什么不引入 `vendor/dsh` Tier B（逐文件 100% 覆盖率门槛）？**
  与本仓 [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 冲突。

---

## 验收标准

| 编号 | Behavior | Class | Input/state | Pass/fail signal | Negative/recovery | Evidence owner | Human judgment |
|---|---|---|---|---|---|---|---|
| **AC1** | 根工具链对齐、`tsconfig.json` Solution Root 与 Vitest `--no-webstorage` | Deterministic logic | `package.json`、`tsconfig.json`、`vitest.config.ts` | `pnpm typecheck` 5 份配置全 0 错；`oxlint --type-aware tests/` 零因 `tsconfig` 造成的 `error` 型误报 | 故意遗漏 await 精确命中 | `pnpm typecheck` · `checks/gates/vendor-release.mjs` · `checks/gates/resolution.mjs` | none |
| **AC2** | `oxlint` 全家桶与 `jscpd` 全仓绿灯且禁 `**/lib/**` 误伤 | Deterministic logic | `.oxlintrc.json`、`.oxlintrc.staged.json`、`.jscpd.json` | `pnpm lint`（163 文件 0 告警/0 报错）与 `pnpm dup`（102 文件 0 克隆）全绿 | 负控红灯复绿 | `.oxlintrc.json` · `.jscpd.json` · `pnpm lint && pnpm dup` | none |
| **AC3** | `pre-commit` + `pre-push` 双速 git hook 管理 | Deterministic logic | `tools/maintenance/install-hooks.mjs` | `--install && --check` 安装并验过 `pre-commit` 与 `pre-push` | 非托管保护与沙箱单测全绿 | `tests/checks/install-hooks.test.mjs` | none |
| **AC4** | 既有门禁/车道 `.ts`/`.tsx` 兼容 | Deterministic logic | `checks/verify/run.mjs`、`checks/test/lanes.mjs` | `probeFiles` / `dshHome` / `lanes` 均兼容 `.ts`/`.tsx` | 负例触发且车道归属正确 | `tests/checks/test-runner.test.mjs` · `tests/checks/v2-gates.test.mjs` | none |
| **AC5** | 6 项结构/语言/消费端机械守卫全接线且过负例红测 | Deterministic logic | `checks/gates/`、`checks/verify/verify-checks.mjs`、`checks/verify/run.mjs` | 6 项守卫经 `gateWiringProblems` 接线并在真树 0 违例通过 | 6 组正/负控单测在 `v2-gates.test.mjs` 全过 | `tests/checks/v2-gates.test.mjs` · `pnpm verify` | none |
| **AC6** | 产品包与测试清债、入口收敛与 `NodeNext` 消费 | Deterministic logic + Orchestration | `packages/*/src`、`tests/` | 入口仅含允许导出；Client 3 条跨域边清零；`NodeNext` 通过；`tests/` 163 文件 0 告警；`unknown-casts` 棘轮净降至 48 处 | `tests/composition/built-esm.e2e.mjs` 与全量 spec 绿 | `pnpm test` · `pnpm dup` · `pnpm lint` | none |
| **AC7** | 现行文档更新与全仓终局回归 + `vendor/dsh` 零改动 | Orchestration | `docs/policy.md`、`docs/reference/commands.md`、`vendor/dsh` | 全量验证地板绿；Gate 13–17 全绿；`git -C vendor/dsh status` 为空 | 存在脏 `vendor/dsh` 或回链时 `pnpm verify` 立即红 | `pnpm verify` · `pnpm cdp:journeys` | none |

---

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 依赖、根 tsconfig 与 Vitest** | Step 1–2：根 `devDependencies`（`oxlint`/`tsgolint`/`sonarjs`/`@stylistic`/`jscpd`/`vitest`）、`tsconfig.json` Solution Root、`vitest.config.ts` `--no-webstorage` | 已验收 | `pnpm typecheck` 5 份配置 0 错，`pnpm lint` 启用 `--disable-nested-config` 跨 163 文件 0 错（Anchor 0 `1bc0531` + 收尾验证） |
| **S2 · Oxlint / jscpd 配置与 pre-commit** | Step 3–4：`.oxlintrc*.json`、`.jscpd.json`、`install-hooks.mjs` `pre-commit` + `pre-push` 与沙箱单测 | 已验收 | `install-hooks --install && --check` 双 hook 绿，`tests/checks/install-hooks.test.mjs` 通过，`tests/checks` 全绿 |
| **S3 · 既有门禁兼容与 6 项结构守卫** | Step 5–6：`verify/run.mjs`、`lanes.mjs`、`languageDisciplineProblems`、`pluginEntryExtraExportProblems`、`unknownCastRatchetProblems`、`clientDomainGraphProblems`、`nodeNextTypesProblems`、`exportJsdocProblems` + 负控单测 | 已验收 | `tests/checks/v2-gates.test.mjs` 全过，`pnpm probe:gates` 18/18 红测，`pnpm verify` 17 checks + `wiring` 全绿 |
| **S4 · 产品包格式提交与 Core/Host 清债** | Step 7.1–7.3：`style(packages)` 纯格式 commit（`d9a8c9b` 写入 `.git-blame-ignore-revs`）、`cabinet-core` & `host` 告警/克隆清零、`src/index.ts`/`src/roster.ts`/`src/client/index.ts` 入口收敛 | 已验收 | `packages/` 全部 `oxlint --type-aware` 0 告警、`pnpm dup` 102 文件 0 克隆、`tests/composition/v2-bundle.spec.ts` 与 `built-esm.e2e.mjs` 通过 |
| **S5 · Client/Tests 清债、文档同步与全链回归** | Step 7.4 & Step 8：Client（Layer-0 `chrome/reader-nav.ts` 3 边清零、0 `clientDomainGraphProblems`、`clientBudgetNotice === null`）、`tests/` 全量 `oxlint` 0 告警与 `unknown-casts.baseline.json` 净降至 48 处/25 文件（修 `prompt-and-schema-snapshot.spec.ts` `reconcileRoster: true` 消去后台竞态）、同步 `docs/policy.md`/`docs/reference/commands.md`/`checks/gates/README.md`/`tools/maintenance/README.md` 与全链回归 | 已验收 | `pnpm build && pnpm typecheck && pnpm lint && pnpm dup && pnpm test`（68 文件 / 583 用例 583/583 通过，checks=16/spec=49/e2e=2/live=1）`&& pnpm verify`（17/17）`&& pnpm probe:gates`（18/18）`&& pnpm cdp:journeys`（12/12）全绿，`git -C vendor/dsh status --short` 为空 |

---

## 关闭条件

全部 AC1–AC7 已取得真实命令绿灯、全部切片 `S1–S5` 已验收、现行文档载体（`docs/policy.md`、`docs/reference/commands.md`、`checks/gates/README.md`、`tools/maintenance/README.md`）同步到位且 `status: 已结` / `可关闭：是` 已随 `git mv` 迁入 `_backlog/_archive/settled_issues/`。
