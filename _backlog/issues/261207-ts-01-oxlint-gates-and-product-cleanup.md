---
status: 待落地
opened: 2026-12-07
---

# 重构：[1/3 · Phase 0+1] 搭建对齐 `vendor/dsh` 的 Oxlint/jscpd/pre-commit 基座、6 项结构守卫与产品包清债

> 立卡：2026-12-07 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：否
> 来源与授权：**本卡源自定性调研 [261207-typescript-alignment-with-vendor-dsh](../research/261207-typescript-alignment-with-vendor-dsh/README.md)（[原则与 ADR 核查](../research/261207-typescript-alignment-with-vendor-dsh/261207-dsh-ts-alignment-principles-and-adr-check.md)、[实盘语言审计](../research/261207-typescript-alignment-with-vendor-dsh/261207-assistant-language-audit.md)、[三卡重构路线图](../research/261207-typescript-alignment-with-vendor-dsh/261207-assistant-ts-refactoring-roadmap.md)）；`待落地` 不代表实施授权，须待用户点名授权后按 `## 切片台账` 推进。**
> 计划持久化去向：更新 [`docs/policy.md`](../../docs/policy.md) 现行纪律条款；若收口评审确认工具链/入口收敛形成跨期权衡，按 [`notes/AGENTS.md`](../../notes/AGENTS.md) 评估并挂回活拥有者文档（计划路径占位 `` `notes/implemented/process/<yymmdd>-ts-lint-and-entry-discipline.md` ``，未落地前禁建空 note）。

## 外部结果三要素

- **触发**：人类维护者点名授权执行本卡（可单独止步于本卡拿 ~80% Tier A 工程红利，或继续解锁下游 [ts-02](261207-ts-02-client-dual-face-tsx-and-css-modules.md) 与 [ts-03](261207-ts-03-scripts-and-checks-ts-convergence.md)）。
- **用户与维护者得到**：一套与 [`vendor/dsh`](../../vendor/UPSTREAM.md)（`dsh-v0.2.2-rc.5`）同口径的高速类型感知 Lint（`oxlint` + `oxlint-tsgolint` + `sonarjs` + `@stylistic`）与克隆检测（`jscpd`）、秒级 `pre-commit` 拦截、阻断全仓新增 `.mjs` 与结构回潮的 6 项机械守卫，以及完成全部 103 个产品 TS 文件（`cabinet-core` + `host` + `client`）零告警/零克隆/极简入口的洁净基线——且**零产品外部 UI/行为变化、零 `vendor/dsh/` 改动**。
- **完成条件**：`pnpm typecheck && pnpm lint && pnpm dup && pnpm test && pnpm verify && pnpm cdp:journeys` 全部绿灯，6 项新守卫在 `tests/checks/v2-gates.test.mjs` 全部走过「先红后绿」负例证明，`git -C vendor/dsh status --short` 为空。

---

## 当前情况与核心缺口（基线 `2e4dcc2` 实测）

1. **产品包已是 100% 严格 TS，但处于 `oxlint` / `jscpd` 真空中**：
   - `packages/cabinet-core/src`（51 `.ts`, `13,317L`）+ `packages/dsh-smart-assistant/src`（Host/入口 26 `.ts`, `12,557L` + Client 26 `.ts`, `7,438L`）共 103 个 TS 文件，实测跑 [`vendor/dsh/.oxlintrc.json`](../../vendor/dsh/.oxlintrc.json) 同款配置仅耗时 **`1.85s`**，直接命中 **`1,749` 条诊断**（`789` 可 `--fix` 的 `@stylistic`、`253` `@stylistic/max-len > 140`、`7` `sonarjs`、`700` `typescript`/core）：
     - 其中直接揪出 **`31` 处 `typescript/no-deprecated`**（30 处 Host 对上游 [`session/src/index.ts`](../../vendor/dsh/packages/core/session/src/index.ts#L772-L779) 已弃用 `ownEvents()`/`snapshotEvents()` 的调用 + 1 处 `src/host/ifc-hooks.ts` Node `dns.lookup` 的 `verbatim`）、**`1` 处真冗余分支**（[`packages/dsh-smart-assistant/src/client/matter-cards.ts:223`](../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L223) `kind === 'dispatched' ? 'running' : 'running'`）、`16` 处 `require-await`、`8` 处 `host` + `8` 处 `client` `no-unsafe-member-access`、`6` 处 `use-unknown-in-catch-callback-variable`；
   - 实测 `jscpd`（`60 tokens / 6 lines / mild`）命中产品包 **`25` 处精确克隆（`254L, 0.77%`）**：`cabinet-core` `9` 处、`host` `16` 处、`client` `0` 处。
2. **根 [`tsconfig.json`](../../tsconfig.json) 缺少 `"references"` 导致 `tests/` type-aware lint 失明**：
   - 实测 `oxlint --type-aware tests/` 时，因为根 `tsconfig.json` 写了 `"include": []` 且未列出 `"references"`，`tsgolint` 按文件向上找不到 [`tsconfig.test.json`](../../tsconfig.test.json)，把测试内的被测符号全判为 `error` 型而误报 `7,816` 条 `no-unsafe-*`。
3. **缺少 6 项上游核心结构守卫与「零新增 `.mjs`」停血线**：
   - [`src/index.ts`](../../packages/dsh-smart-assistant/src/index.ts#L41-L61) 除 `{ name, inject, Config, apply, CabinetHostService }` 外多导出 17 个内部钩子/常量；[`src/roster.ts`](../../packages/dsh-smart-assistant/src/roster.ts#L14-L15) 多导出 `registerCabinetRoutes`；[`src/client/index.ts`](../../packages/dsh-smart-assistant/src/client/index.ts#L81) 多导出零消费者 `readerPrimitives`；全仓唯一消费者仅 [`tests/host/observability.spec.ts:17`](../../tests/host/observability.spec.ts#L17)；
   - 全仓有 `105` 处 `as unknown` / `<unknown>`（产品包 47 + 测试 58），缺防增棘轮；
   - Client 以 `chrome/` 为共享契约层时仅 `3` 条跨域边（`home/source-linked-reader.ts:5` → `../hub/markdown-safe`，`reader-tab.ts:8-9` → `./home/*`），可当场清零并封死；
   - 缺 `verify-node-next-types`（已实测外部 `NodeNext` 消费 `lib/{index,roster}.d.ts` 通过）与 `verify-export-jsdoc`（`restrictedPackages` 口径）；
   - 缺机械阻断新增 `.mjs` 的语言纪律闭集守卫，且既有 [`checks/verify/run.mjs`](../../checks/verify/run.mjs)（`:143, :196, :258-259`）与 [`checks/test/lanes.mjs`](../../checks/test/lanes.mjs#L291) 存在 `.mjs` 硬编码盲区。
4. **`devDependencies` 局部缺口 + 只有 `pre-push` 缺 `pre-commit`**：根 `package.json` 缺 `oxlint`、`oxlint-tsgolint`、`eslint-plugin-sonarjs`、`@stylistic/eslint-plugin`、`jscpd`；[`vitest.config.ts`](../../vitest.config.ts) 缺 `--no-webstorage`；[`tools/maintenance/install-hooks.mjs`](../../tools/maintenance/install-hooks.mjs) 尚未管理 `pre-commit` staged lint。

---

## 已知与未决

- **ADR 三步核查结论（全部已核实，见 [原则与 ADR 核查](../research/261207-typescript-alignment-with-vendor-dsh/261207-dsh-ts-alignment-principles-and-adr-check.md) §三）**：
  - 严守 [`vendor/UPSTREAM.md`](../../vendor/UPSTREAM.md)（零改 `vendor/dsh/`）、[`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)（**拒 Tier B 覆盖率 KPI、禁 retry**）、[`notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`](../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md) 与 [`docs/policy.md` §二.5](../../docs/policy.md#L34)（**不增脱离运行时的纯文档/词数元门禁**）、[`notes/implemented/process/2026-12-03-anti-drift-guardrails.md`](../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)（新结构守卫折入既有 16 条门禁分组并在 `checks/verify/verify-checks.mjs` 接线）、[`notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md`](../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)（全部新依赖只进根 `devDependencies`）。
- **已拍板关键细节**：
  - `src/client/` 迁 `.tsx` + `*.module.css` + 双编译面故意**不塞入本卡**，由 [ts-02](261207-ts-02-client-dual-face-tsx-and-css-modules.md) 独立承担，但本卡先帮 Client 清掉 `oxlint` 告警、冗余分支、`max-len > 140` 与 3 条跨域边，并顺手让 `verify-client-domain-graph` 将 `chrome/` 识别为契约层（`ts-02` 再演进至 `contract/`）；
  - Host `30` 处 `ownEvents()`/`snapshotEvents()` 严格遵循上游 [`2026-09-09` Note](../../vendor/dsh/.agents/notes/implemented/architecture/2026-09-09-deprecate-synchronous-session-event-reads.md)：先评估是否可安全改为基于投影/增量流，确需暂保留的既有调用点加行级 `// oxlint-disable-next-line typescript/no-deprecated -- existing reader deferred per 2026-09-09 DSH policy`，绝不关全仓 `no-deprecated`；
  - `pnpm` 锁文件与运行期依赖：`packages/dsh-smart-assistant/package.json` `dependencies` 保持仅 `"yaml": "^2.8.1"`。
- **未决项**：无（`ts-01` 完成后可独立决定直接收口或继续启动 `ts-02` / `ts-03`）。

---

## 详细实施步骤与细则

### Step 1 · 对齐根 [`package.json`](../../package.json) 与子包 `devDependencies`
1. 在根 `package.json` `devDependencies` 按 [`vendor/dsh/package.json`](../../vendor/dsh/package.json) 对齐版本补充：
   - `"oxlint": "1.81.0"`
   - `"oxlint-tsgolint": "7.0.2001"`
   - `"eslint-plugin-sonarjs": "^4.2.0"`
   - `"@stylistic/eslint-plugin": "^5.10.0"`
   - `"jscpd": "^5.1.2"`
   - 将根 `vitest` 从 `^4.1.8` 对齐至 `^4.1.11`（与子包 `@vitest/coverage-v8: "4.1.11"` 及 `vendor/dsh` 一致），并把 `tsdown`、`@vitest/coverage-v8`、`@types/react`、`@types/react-dom` 同步补齐到根（或保留子包 `build` 所需并确保版本号完全一致，防止双包/双实例漂移）。
2. 在根 `package.json` `scripts` 新增：
   - `"lint": "oxlint --type-aware ."`
   - `"lint:fix": "oxlint --type-aware --fix ."`（实测如有跨插件二次可修则跑两遍，见 `vendor/dsh/scripts/run-oxlint.ts`）
   - `"lint:staged": "oxlint --config .oxlintrc.staged.json --no-error-on-unmatched-pattern"`
   - `"dup": "jscpd --config .jscpd.json packages"`
3. 核验 `packages/dsh-smart-assistant/package.json` `dependencies` 仅保留 `"yaml": "^2.8.1"`、`packages/cabinet-core/package.json` 零 `@deepseek-ai/*` 依赖、且 `pnpm install` 不修改 `vendor/dsh`。

### Step 2 · 改造根 [`tsconfig.json`](../../tsconfig.json) Solution Root 与补齐 [`vitest.config.ts`](../../vitest.config.ts)
1. 改造根 `tsconfig.json`：保留 `"extends": "./tsconfig.base.json"` 与 `"files": []`（不自己编译文件），增补 `"references"` 指向 `packages/cabinet-core/tsconfig.json`、`packages/dsh-smart-assistant/tsconfig.json`、`tsconfig.test.json`、`tsconfig.scripts.json`、`tsconfig.scripts.strict.json`（必要时为 `tests/tsconfig.json` 提供继承 `./tsconfig.test.json` 的轻量指针），使 `oxlint --type-aware` 在不手动传 `--tsconfig` 时能自动解析 `tests/**/*.ts` 的真实程序上下文，**彻底消灭 7,816 条假 `error` 型误报**。
2. 检查 [`checks/gates/resolution.mjs`](../../checks/gates/resolution.mjs)（Gate 6）与根 `pnpm typecheck`：确保 `pnpm typecheck` 仍逐一检查各子配置且零破坏既有 `--noEmit` 契约（禁止用 `tsc -p tsconfig.json` 静默空跑）。
3. 更新 [`vitest.config.ts`](../../vitest.config.ts)：在 `test` 下显式补齐 `execArgv: ['--no-webstorage']`（对齐 `vendor/dsh/vitest.config.ts`，防止 Node 24 原生 WebStorage 污染 DOM 环境），保持 `pool: 'forks'`、React 单实例 alias 与 `coverage` 仅报告不设阈值。

### Step 3 · 落地 `.oxlintrc.json`、`.oxlintrc.staged.json` 与 `.jscpd.json`
1. 创建根 `.oxlintrc.json`（100% 镜像 [`vendor/dsh/.oxlintrc.json`](../../vendor/dsh/.oxlintrc.json) 口径）：
   - `categories: { correctness: "off" }`，`options: { reportUnusedDisableDirectives: "warn", typeAware: true }`，`env: { builtin: true }`；
   - **`ignorePatterns` 硬规则**：**必须精确写 `"packages/dsh-smart-assistant/lib/**"`，绝对禁止写 `"**/lib/**"`**（避免静默跳过 `packages/cabinet-core/src/lib/` 同类目录、[`checks/eval/lib/`](../../checks/eval/lib/) 与 [`tools/dev/lib/`](../../tools/dev/lib/)）；另忽略 `vendor/**`、`runtime/**`、`_dist/**`、`**/node_modules/**`、`**/*.js`、`**/*.mjs`、`**/*.config.ts`、`tests/fixtures/**`；
   - **Overrides 1 & 2（共享严格规则 + `src` 加强）**：覆写 `packages/*/src/**/*.{ts,tsx}`、`tests/**/*.{ts,tsx}`，开启全部 ~65 条 `typescript/*`（`no-floating-promises`、`no-misused-promises`、`no-explicit-any`、`no-unsafe-*`、`no-non-null-assertion`、`no-unnecessary-condition`、`switch-exhaustiveness-check`、`use-unknown-in-catch-callback-variable`、`no-deprecated`、`await-thenable`、`only-throw-error` 等）与 `no-restricted-properties`（禁 `crypto.randomUUID`）；
   - **Override 3（`tests/**/*.{ts,tsx}` 放宽）**：保留上游测试 5 条放宽（`no-non-null-assertion`、`no-unnecessary-condition`、`only-throw-error`、`require-await`、`restrict-template-expressions`），并将 `typescript/no-deprecated` `allow` 列表按本仓映射指向 `vendor/dsh/packages/core/session/src/index.ts` 的 `['snapshotEvents', 'eventAt', 'ownEvents']`；
   - **Overrides 4 & 5（`sonarjs` 8 条 + `@stylistic` 10 条含 `max-len: 140`）**：2 空格缩进、无分号、单引号、`comma-dangle: always-multiline`、`max-len: 140`（`ignoreUrls/ignoreStrings/ignoreTemplateLiterals: true`）。注：若对 `tests/` 的 7,800+ 非类型感知残余已修复完且仍存少量 `tests/` 风格债，可先同卡修净或仅在 `src/` 清零后把 `tests/` 同步纳管，不允许永久放宽规则组。
2. 创建根 `.oxlintrc.staged.json`：`extends: ["./.oxlintrc.json"]`、`options: { typeAware: false }`，供 `pre-commit` 秒级放行。
3. 创建根 `.jscpd.json`：
   ```json
   {
     "minTokens": 60,
     "minLines": 6,
     "mode": "mild",
     "format": ["typescript", "tsx"],
     "pattern": "**/*.{ts,tsx}",
     "ignore": ["**/tests/**", "**/tsdown*.config.ts", "packages/dsh-smart-assistant/lib/**", "vendor/**", "runtime/**", "_dist/**"],
     "reporters": ["console"],
     "exitCode": 1,
     "noColors": true,
     "noTips": true
   }
   ```

### Step 4 · 扩展 [`tools/maintenance/install-hooks.mjs`](../../tools/maintenance/install-hooks.mjs) 支持 `pre-commit` + `pre-push`
1. 保持既有 `pre-push`（`pnpm typecheck && pnpm verify:fast` + 高爆面提示 + `vendor/dsh` 洁净检查）不变；
2. 新增 `renderPreCommitHook()` 并在 `--install` / `--check` / `--uninstall` 时一并管理 `.git/hooks/pre-commit`（带同一 `MANAGED_HOOK_MARKER`，拒覆写第三方未托管 hook 除非 `--force`，尊重 `CABINET_SKIP_PRE_COMMIT_HOOK=1`）：
   - 拦阻 `vendor/dsh` 任何修改或未跟踪文件、或非 detached tag；
   - 运行 `git diff --cached --check` 拦截行尾空白与冲突标记；
   - 收集暂存区内匹配 `*.{ts,tsx,mts,cts}` 且不在 `vendor/` 下的文件，调用 `./node_modules/.bin/oxlint --config .oxlintrc.staged.json --no-error-on-unmatched-pattern --fix` 并在成功修复后 `git add` 回暂存区；若存在残余报错则阻断 commit。
3. 在 [`tests/checks/install-hooks.test.mjs`](../../tests/checks/install-hooks.test.mjs) 补充 `pre-commit` 安装、状态检查、卸载、非托管保护与 staged lint 命令渲染测试（按真实沙箱 git worktree 验证）。

### Step 5 · 修补现有门禁与测试车道的 `.mjs` 硬编码盲区
1. [`checks/verify/run.mjs`](../../checks/verify/run.mjs)：
   - `:143` `probeFiles`：`walk(join(repoRoot, 'probes'), ['.mjs', '.ts'])`（同步扫描未来迁为 `.ts` 的探针）；
   - `:196` `launcherText`：优先读 `tools/dev/dsh.ts`，不存在时回退 `tools/dev/dsh.mjs`；
   - `:258-259` `dshHomeInheritanceProblems`：`tools/` 与 `probes/` 同时扫描 `['.mjs', '.ts']`；
   - 顺手在 `checks/gates/resolution.mjs` 与 `run.mjs` 检查根 `tsconfig.json` `references` 不得漏掉 `tsconfig.scripts.json` 等。
2. [`checks/test/lanes.mjs`](../../checks/test/lanes.mjs)：
   - `:18` 保持 `checks` 兼容，`:25` `spec` 扩展 `['.spec.ts', '.spec.tsx', '.spec.mjs']`（为 `ts-02` TSX 测试预铺路）；
   - `:291` 放宽 `checks` 车道判定为 `.test.mjs` 或 `.test.ts`（使下游 `ts-03` 可分批迁移 `tests/checks/`），同步更新 [`tests/checks/test-runner.test.mjs`](../../tests/checks/test-runner.test.mjs)。

### Step 6 · 实现并注册 6 项结构/语言/消费端机械守卫（先红后绿）

严格遵守 [`docs/policy.md` §二.5](../../docs/policy.md#L34) 与 [`2026-12-03-anti-drift-guardrails.md`](../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)——**不扩出纯文档元门禁，直接将 6 项消灭真实缺陷类的守卫写进 `checks/gates/` 并导出进 [`checks/verify/verify-checks.mjs`](../../checks/verify/verify-checks.mjs) + [`checks/verify/run.mjs`](../../checks/verify/run.mjs)（`wiring` 元门禁零漏接）**：

1. **`languageDisciplineProblems`（归属 Gate 6 / `checks/gates/resolution.mjs` 或独立核 `checks/gates/code-discipline.mjs`）**：
   - 冻结全仓合法非 TS 闭集：
     - **3 项永久闭集**：`packages/dsh-smart-assistant/bootstrap.mjs`（Class C）、`tools/dev/dev-tab-diag/{index,client}.js`（Class C）、`tools/dev/{env,prepare,setup,start}.sh`（Class B）；
     - **2 项过渡期闭集基线文件**（如 `checks/quality/legacy-mjs-allowlist.json` 或受控常量清单）：精确列出存量 `80` 份 `checks/`/`tools/`/`probes/` `.mjs` + `2` 份 `.d.mts` + `17` 份 `tests/` `.mjs`；
   - **双向严格**：任何**未在闭集内的新增 `.mjs`/`.js` 代码文件立即判红**；任何已从磁盘删除或迁成 `.ts` 却仍滞留基线的条目**同样判红**（防止基线说谎与过期僵尸条目）。
2. **`pluginEntryExtraExportProblems`（归属 Gate 2 / `checks/gates/architecture-boundary.mjs`，复刻 [`vendor/dsh/scripts/verify-plugin-entry-exports.ts`](../../vendor/dsh/scripts/verify-plugin-entry-exports.ts) 核心）**：
   - 扫描 `packages/dsh-smart-assistant/src/{index,roster}.ts`（以及 `src/client/index.ts` 的 `clientFactory` 返回键值集）：Node 函数插件入口经 TS Compiler API 解析实际值导出（排除 `export type`），只允许 `name`、`inject`、`Config`、`apply` 与继承自 Cordis `Service` / 全局 `Error` 的类；**零历史债务白名单（本卡 Step 7 当场清零）**。
3. **`unknownCastRatchetProblems`（归属 Gate 2 / `checks/gates/architecture-boundary.mjs`，复刻 [`vendor/dsh/scripts/verify-no-unknown-casts.ts`](../../vendor/dsh/scripts/verify-no-unknown-casts.ts)）**：
   - 用 `typescript` AST 遍历非 `vendor/`/`lib/`/`runtime/` 源码与测试，提取 `as unknown` / `<unknown>` / 含 `unknown` 联合断言的语法 Token SHA-256 指纹，比对 [`checks/gates/unknown-casts.baseline.json`](../../checks/gates/)（初始精确冻结当前 `105` 处：`47` 包 + `58` 测试）；支持 `--prune`（或提示删去已移除项），**任何新增或抬高计数立即判红**。
4. **`clientDomainGraphProblems`（归属 Gate 2 / `checks/gates/architecture-boundary.mjs`，复刻 [`vendor/dsh/scripts/verify-client-domain-graph.ts`](../../vendor/dsh/scripts/verify-client-domain-graph.ts)）**：
   - 扫描 `packages/dsh-smart-assistant/src/client/**/*.{ts,tsx}`：Layer 0 共享契约目录暂设 `Set(['chrome', 'contract'])`（`ts-02` 规范化后收紧到 `contract`），Layer 1 域目录（如 `home/`、`hub/`、后续域子目录）严禁跨兄弟域互相 `import`，Layer 1 顶层非装配文件严禁反向导入子域，仅 Layer 2 `index.ts`（或 `apply.ts`）可跨域装配；**零债务白名单（Step 7 清零那 3 条边）**。
5. **`nodeNextTypesProblems`（归属 Gate 12 / `checks/gates/self-containment.mjs`，复刻 [`vendor/dsh/scripts/verify-node-next-types.ts`](../../vendor/dsh/scripts/verify-node-next-types.ts)）**：
   - 检查 `packages/dsh-smart-assistant/lib/**/*.d.{ts,mts}` 中相对说明符是否均带扩展名，并在 `runtime/tmp/` 构造临时 `moduleResolution: "NodeNext"` 外部项目 `import` `dsh-smart-assistant` 与 `dsh-smart-assistant/roster` 跑 `tsc --noEmit --skipLibCheck false`。
6. **`exportJsdocProblems`（归属 Gate 6 / `checks/gates/resolution.mjs`，按 [`vendor/dsh/scripts/verify-export-jsdoc.ts`](../../vendor/dsh/scripts/verify-export-jsdoc.ts) `restrictedPackages` 口径）**：
   - 仅当包 `exports` 不含 `./src/*` 时，检验对外公开导出（`src/index.ts`、`src/roster.ts` 及其它 `exports` 指向模块；自动豁免协议槽 `name`/`inject`/`Config`/`reusable`/`apply` 与继承文档）；对 `CabinetHostService`、`CabinetRosterService` 与导出类公开方法确保 JSDoc 完备。
7. 在 [`tests/checks/v2-gates.test.mjs`](../../tests/checks/v2-gates.test.mjs) 为以上 6 项守卫全部编写**独立正控 + 负控单测**，并人工实测临时触发红灯再恢复绿灯。

### Step 7 · 产品包全量清债（严格拆 commit：先纯格式 `--fix`，后语义重构）

1. **Commit A（纯格式提交 + `.git-blame-ignore-revs`）**：
   - 对 `packages/cabinet-core/src` 与 `packages/dsh-smart-assistant/src` 运行 `oxlint --fix` 消除约 `789` 条 `@stylistic` 格式差异（`indent`、`member-delimiter-style`、`semi`、`arrow-parens`、`quotes`）；
   - 单独提交 `style(packages): apply oxlint stylistic formatting` 并将该 commit SHA 写入根 `.git-blame-ignore-revs`；
   - 同步将 `packages/` 内非样式文件超过 `140` 字符的 `253` 行（主要在 `client` 201 行）合理折行，彻底清除历史单行压行化石（注意核对 `tests/composition/v2-bundle.spec.ts` 非空白字符预算应几乎不变甚至更净）。
2. **Commit B（`cabinet-core` 语义清债）**：
   - 清理 `58` 处 `no-non-null-assertion`、`9` 处 `no-unnecessary-condition`、`6` 处 `no-misused-spread`、`5` 处 `sonarjs/duplicates-in-character-class`（正则字符类重复字符）、`5` 处 `no-unsafe-assignment`、`2` 处 `only-throw-error`；
   - 提取共享辅助函数消除 `cabinet-core` **全部 `9` 处 `jscpd` 克隆**（`growth/proposals.ts`、`growth/telemetry.ts`、`knowledge/catalog.ts`↔`index-engine.ts`、`roster/pack.ts`、`roster/rotation.ts`、`verify/reader.ts`）。
3. **Commit C（`host` 语义清债 + 入口导出收敛）**：
   - 修掉 `src/host/ifc-hooks.ts` `dns.lookup` 弃用 `verbatim` → `order`；
   - 逐一审阅 `host` **30 处 `ownEvents()` / `snapshotEvents()`**：能安全切至增量监听或投影读的切走；无法在本卡安全等价替换的既有读点按上游 `2026-09-09` Note 规范加带原因的行级注释 `// oxlint-disable-next-line typescript/no-deprecated -- <reason>`，同时保证绝对零新增调用；
   - 清理 `host` 其余 `oxlint` 告警（`require-await` 16、`no-unsafe-member-access` 8、`no-non-null-assertion` 25、`no-unnecessary-condition` 125 等）与 **全部 `16` 处 `jscpd` 克隆**（`dispatch-coordinator.ts`、`seat-lifecycle.ts`、`roster-bridge.ts`、`routes/*`、`growth-coordinator.ts`、`ifc-hooks.ts`、`verify-tool.ts`）；
   - **入口收敛**：
     - 将 [`tests/host/observability.spec.ts:17`](../../tests/host/observability.spec.ts#L17) 改为直接从 `../../packages/dsh-smart-assistant/src/host/observability.ts` 导入 observability 函数与常量；
     - 从 [`src/index.ts`](../../packages/dsh-smart-assistant/src/index.ts#L41-L61) 移除 `installIfcHooks`、`installBrainHooks`、`installGrowthCoordinator`、`CabinetGrowthCoordinator`、`installVerifyTools`、`formatCabinetDiagnostics`、`installDiagnosticsCommand` 及 11 个 observability 导出，仅保留 `{ name, inject, Config, apply, CabinetHostService }`；
     - 从 [`src/roster.ts`](../../packages/dsh-smart-assistant/src/roster.ts#L14-L15) 移除 `registerCabinetRoutes`，仅保留 `{ name, inject, apply, CabinetRosterService }`；
     - 从 [`src/client/index.ts`](../../packages/dsh-smart-assistant/src/client/index.ts#L81) 移除零消费者的 `readerPrimitives` 导出，同时补全公开导出类的标准 JSDoc。
4. **Commit D（`client` 语义清债 + 域分层 3 边清零）**：
   - 修复 [`matter-cards.ts:223`](../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L223) `sonarjs/no-all-duplicated-branches` 冗余三元分支；
   - 清理 `client` 剩余 `no-confusing-void-expression`（216）、`use-unknown-in-catch-callback-variable`（6）、`no-unsafe-return`（3）、`no-unsafe-member-access`（8）、`no-non-null-assertion`（31）、`no-unnecessary-condition`（55）；
   - **清零 Client 域图全部 3 条跨域边**：把 `hub/markdown-safe.ts`（或共享渲染契约/接口）下沉/迁至 `chrome/`（或通过 `index.ts` 注入 `MarkdownSafe` 依赖到 `SourceLinkedReader`），并把 `reader-tab.ts` 与 `home/` 对齐入域目录或通过 `index.ts` 装配，使 `verify-client-domain-graph` **0 债务通过**。

### Step 8 · 现行文档入册与全链验证
1. 更新 [`docs/policy.md`](../../docs/policy.md)：在 16 条门禁总表对应分组中登记新增/强化的语言闭集、未知断言棘轮、入口导出、Client 域图、`NodeNext` `.d.ts` 与公开 JSDoc 检查，以及 `pnpm lint` / `pnpm dup` 门禁说明（**严禁在 `docs/` 写入任何指向 `_backlog/` 的链接**，遵守 Gate 14）。
2. 更新 [`docs/reference/commands.md`](../../docs/reference/commands.md) 登记 `pnpm lint`、`pnpm lint:fix`、`pnpm lint:staged`、`pnpm dup`。
3. 如实跑全链验证并核对 `vendor/dsh`：
   ```sh
   pnpm build && pnpm typecheck && pnpm lint && pnpm dup && pnpm test && pnpm verify && pnpm cdp:journeys
   git -C vendor/dsh status --short
   ```
   （若改到 `tests/` 的 74 文件，亦跑 `oxlint --type-aware tests/` 验证测试集零新增告警且已接入根 Solution Root；若 `tests/` 清债体量大，严禁删减或放松测试断言，纯格式同走 `style:` commit。）

---

## 方案与取舍

- **为什么合并“基座 + 6 守卫 + 产品包 103 文件清债”为一卡，而不只建配置文件？**
  如果不当场把产品包的 1,749 条 `oxlint` 告警（含 `matter-cards.ts:223` 死分支、31 处弃用、789 处格式）、25 处克隆、17+1 个多余入口导出与 3 条 Client 跨域边清掉，就不得不在 `.oxlintrc.json` / `.jscpd.json` / 守卫里留下一大堆豁免白名单，制造“先立白名单再慢慢清”的二次债务；本仓这几项体量恰好只需 ~1 天即可一次性清零白名单，收益极高。
- **为什么暂不把 Client `26 .ts -> .tsx + *.module.css` 放进本卡？**
  Client 形态切换涉及双编译面 `tsconfig`、`tsdown` 从 `iife` 切 `cjs` + `lightningcss`、HMR 样式回收与 `walk:dirty` 5 视口浏览器视觉验证，剥离为 [ts-02](261207-ts-02-client-dual-face-tsx-and-css-modules.md) 后本卡可以在零视觉回归风险下最快交付全仓工程基座与停血守卫。
- **为什么不引入 `vendor/dsh` Tier B（逐文件 100% 覆盖率门槛）？**
  与本仓 [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 冲突，且本仓靠 61+ 真实场景/矩阵/CDP/Eval 验证世界终态而非刷行覆盖率 KPI。

---

## 验收标准

| 编号 | Behavior | Class | Input/state | Pass/fail signal | Negative/recovery | Evidence owner | Human judgment |
|---|---|---|---|---|---|---|---|
| **AC1** | 根工具链对齐、`tsconfig.json` Solution Root 与 Vitest `--no-webstorage` | Deterministic logic | `package.json`、`tsconfig.json`、`vitest.config.ts` | 根含 `oxlint`/`tsgolint`/`sonarjs`/`@stylistic`/`jscpd`；分包 `dependencies` 仅 `yaml`；`pnpm typecheck` 绿；`oxlint --type-aware tests/` 无因找不到 `tsconfig` 造成的 `error` 型误报 | 故意在某 `.spec.ts` 引入 `const x: Promise<void> = ...` 无 await，`oxlint --type-aware` 精确命中而非全文件 `error` 型崩盘 | `pnpm typecheck` · `checks/gates/vendor-release.mjs` · `checks/gates/resolution.mjs` | none |
| **AC2** | `oxlint` 全家桶与 `jscpd` 全仓（产品包）绿灯且禁 `**/lib/**` 误伤 | Deterministic logic | `.oxlintrc.json`、`.oxlintrc.staged.json`、`.jscpd.json`、`packages/` | `pnpm lint` 与 `pnpm dup` 返回 0 报错、`0` 克隆；`checks/eval/lib` 与 `tools/dev/lib` 未被 `ignorePatterns` 跳过 | 负控：写入超 140 字符 TS 行、未 `await` Promise、6 行复制克隆，三者各自在 `pnpm lint`/`pnpm dup` 失败红灯；删后复绿 | `.oxlintrc.json` · `.jscpd.json` · `pnpm lint && pnpm dup` | none |
| **AC3** | `pre-commit` + `pre-push` 双速 git hook 管理 | Deterministic logic | `tools/maintenance/install-hooks.mjs` | `--install` 在沙箱 repo 生成可执行 `pre-commit` 与 `pre-push`；暂存含 lint 违规 TS 时拦截，可修格式自动 `--fix` 并回暂存 | 第三方自定义 `pre-commit` 未加 `--force` 拒绝覆盖（`refused-unmanaged`）；`CABINET_SKIP_PRE_COMMIT_HOOK=1` 显式放行并打印提示 | `tests/checks/install-hooks.test.mjs` | none |
| **AC4** | 既有门禁/车道 `.ts`/`.tsx` 兼容 | Deterministic logic | `checks/verify/run.mjs`、`checks/test/lanes.mjs` | `probeFiles` 与 `dshHomeInheritanceProblems` 同时扫描 `.mjs`/`.ts`；`spec` 含 `.spec.tsx`；`checks` 允许 `.test.mjs`/`.test.ts` | 模拟 `probes/cdp/bad.ts` 含裸 `/tmp/` 与 `tests/checks/bad.test.ts`，验证门禁能命中且车道归属正确 | `tests/checks/test-runner.test.mjs` · `tests/checks/v2-gates.test.mjs` | none |
| **AC5** | 6 项结构/语言/消费端机械守卫全接线且过负例红测 | Deterministic logic | `checks/gates/`、`checks/verify/verify-checks.mjs`、`checks/verify/run.mjs` | 6 项核心均被 `gateWiringProblems` 检验；在真实树上 0 违例通过 | 6 组独立负例（新增 `.mjs` / 漏删过期允许项、入口多导出、新增 `as unknown`、Client 跨兄弟域引用、`lib/*.d.ts` 丢相对扩展名、公开导出缺 JSDoc）全在 `v2-gates.test.mjs` 必红 | `tests/checks/v2-gates.test.mjs` · `pnpm verify` | none |
| **AC6** | 产品包（103 文件）清债、入口收敛与 `NodeNext` 消费 | Deterministic logic + Orchestration | `packages/cabinet-core/src`、`packages/dsh-smart-assistant/src` | `src/index.ts` 与 `src/roster.ts` 仅含 Loader 导出与 `Service` 类；Client 3 条跨域边清零；`matter-cards.ts:223` 等缺陷已修；外部 `NodeNext` 项目消费 `lib/` 通过 | `tests/composition/built-esm.e2e.mjs`（裸 Node ESM 零 `tsx`）与 `tests/host/observability.spec.ts` 全绿；`style:` 纯格式 commit 记入 `.git-blame-ignore-revs` | `pnpm test` · `pnpm dup` · `pnpm lint` | 确认 `30` 处 `ownEvents` 迁移 vs 行级 `oxlint-disable-next-line` 范围合理 |
| **AC7** | 现行文档更新与全仓终局回归 + `vendor/dsh` 零改动 | Orchestration | `docs/policy.md`、`docs/reference/commands.md`、`vendor/dsh` | `pnpm build && pnpm typecheck && pnpm lint && pnpm dup && pnpm test && pnpm verify && pnpm cdp:journeys` 全绿；Gate 13/14/15/16 全绿；`git -C vendor/dsh status` 为空 | 存在 `vendor/dsh` 脏文件或 `docs/` 回链 `_backlog/` 时 `pnpm verify` 立刻红灯 | `pnpm verify` · `pnpm cdp:journeys` | none |

---

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 依赖、根 tsconfig 与 Vitest** | Step 1–2：根 `devDependencies`、`tsconfig.json` Solution Root、`vitest.config.ts` `--no-webstorage` | 待推进 | — |
| **S2 · Oxlint / jscpd 配置与 pre-commit** | Step 3–4：`.oxlintrc*.json`、`.jscpd.json`、`install-hooks.mjs` `pre-commit` + 单测 | 待推进 | — |
| **S3 · 既有门禁兼容与 6 项结构守卫** | Step 5–6：`verify/run.mjs`、`lanes.mjs`、6 项新守卫核 + `v2-gates.test.mjs` 先红后绿负例 | 待推进 | — |
| **S4 · 产品包格式提交与 Core/Host 清债** | Step 7.1–7.3：`style:` commit + `.git-blame-ignore-revs`、`cabinet-core` & `host` 告警/克隆/入口导出清零 | 待推进 | — |
| **S5 · Client 清债、文档同步与全链回归** | Step 7.4 & Step 8：Client 冗余/压行/3 条跨域边清零、`docs/policy.md` & `commands.md`、全链验证 | 待推进 | — |

---

## 关闭条件

全部 AC1–AC7 取得真实命令绿灯、全部切片转为 `已验收`、确认 `去向` 载体（`docs/policy.md` 及按 `notes/AGENTS.md` 判断是否落 `implemented` note）一致后，翻 `可关闭：是` 与 `status: 已结` 并同变更 `git mv` 迁入 `_archive/settled_issues/`（若不继续做 `ts-02`/`ts-03`，同步核对是否需要更新/归档研究题）。
