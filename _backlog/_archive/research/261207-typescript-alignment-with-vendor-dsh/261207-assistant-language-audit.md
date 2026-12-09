---
topic: ai_dsh_assitant 基线 2e4dcc2 全仓语言、Oxlint、克隆、门禁与本地槽位实盘审计
intent: 记录在当前 HEAD（2e4dcc2，vendor/dsh dsh-v0.2.2-rc.5）实测得到的四层文件盘点、真实 oxlint --type-aware 诊断分布、jscpd 全量克隆清单、6 项上游门禁 Gap、既有门禁硬编码盲区、5 个适配槽位与闭集例外台账
---

# `ai_dsh_assitant` 全仓语言与工程结构实盘审计（基线 `2e4dcc2`）

> 审计时间：2026-12-07 ｜ 仓库基线：`2e4dcc2`（`feat/upgrade-dsh-0.2.2`）｜ 上游钉位：`dsh-v0.2.2-rc.5`（`9c2670d3bce5275e0d1610272958121af87787bb`）。
> 下列所有数据均来自对当前工作区源码与 `vendor/dsh` 真实工具链（`oxlint 1.81.0` + `oxlint-tsgolint 7.0.2001` + `eslint-plugin-sonarjs` + `@stylistic/eslint-plugin` + `jscpd 5.1.2` + `tsc 6.0.3`）的只读干跑实测，零猜估。

---

## 一、全仓四层文件分布与当前工具链现状

| 仓库区域 | 当前文件构成 | 实际行数 | 已有 TS / 运行形态实情 |
|---|---|---|---|
| **纯核源码** `packages/cabinet-core/src/` | **`51 .ts`** | `13,317L` | 100% 严格 TS（`strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` + `noImplicitOverride`），0 `@deepseek-ai/*` 导入 |
| **宿主与入口** `packages/dsh-smart-assistant/src/{index,roster}.ts` + `host/` | **`26 .ts`** | `12,557L` | 100% 严格 TS，`tsdown.node.config.ts` 打 ESM + 内联 `cabinet-core` `.d.ts` 至 `lib/`（不入 Git） |
| **Web Client** `packages/dsh-smart-assistant/src/client/` | **`26 .ts`**（`0 .tsx`） | `7,438L` | 混编在同一个 `packages/dsh-smart-assistant/tsconfig.json`（带 `types: ["node"]`）；`0` 处 `var`，`0` 处 `node:*` 导入；但含 **`342` 处 `ce()`/`createElement()`**、`clientRequire('react')` 桥接，与 **`2,766L / 55,446B` CSS-in-JS 字符串**（[`chrome/theme-styles.ts`](../../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts)）；`tsdown.config.ts` 打 classic-script `iife`（不入 Git） |
| **包独立安装器** `packages/dsh-smart-assistant/bootstrap.mjs` | **`1 .mjs`** | `711L` | 随 `_dist/` 独立分发给外部无构建环境用户直接 `node bootstrap.mjs` 运行（永久 Class C 例外） |
| **测试树** `tests/` | **`57 .ts` + `17 .mjs`** | `34,289L`（TS `28,654L` + MJS `5,635L`） | `74` 文件 = `68` 可执行套件（`checks=16`、`spec=49`、`e2e=2`、`live=1`）+ `6` 份 `helpers/*.ts`；**全部 `17` 份 `.mjs`（16 份 `tests/checks/*.test.mjs` + `tests/composition/built-esm.e2e.mjs`）均已使用 `vitest`**（`0` 份 `node:test`） |
| **裁决脚本** `checks/` | **`41 .mjs`** | `10,760L` | `eval/` 8（`2,872L`）、`gates/` 12（`3,977L`）、`release/` 13（`2,137L`）、`test/` 4（`1,081L`）、`verify/` 4（`693L`）；仅 `7/41` 进 [`tsconfig.scripts.strict.json`](../../../../tsconfig.scripts.strict.json) |
| **运维脚本** `tools/` | **`24 .mjs` + `2 .js` + `4 .sh` + `1 .d.mts`** | `5,165L`(`.mjs`) + `478L`(`.js`) + `507L`(`.sh`) + `68L`(`.d.mts`) | `build/` 1（`123L`）、`dev/` 13（`2,640L`）+ `dev-tab-diag/{index,client}.js`（2 `.js`，跨仓零构建 dev 插件）+ 4 `.sh`、`maintenance/` 7（`1,868L`）、`release/` 3（`534L`）；仅 `3/24` 进严格脚本 tsconfig |
| **探针脚本** `probes/` | **`15 .mjs` + `1 .d.mts`** | `8,072L`(`.mjs`) + `181L`(`.d.mts`) | `cdp/` 13（`6,357L`）、`diagnose/` 2（`1,715L`）+ `diagnose-core.d.mts`；仅 `4/15` 进严格脚本 tsconfig |

**关键定位结论**：本仓已处于 **「起点 B（产品包全 TS + Vitest 4 统一 + `lib/` 不入库，但缺 `oxlint` 全家桶、缺结构门禁、Client 仍为 `.ts`+`ce()`+CSS-in-JS、脚本层 `80 .mjs` 待收口）」**。相比 `ai_dsh_bsimulation` 整改前基线（`140 .mjs` 产品源码 + `279 .mjs` `node:test` + `client.js` 入库），本仓最重的产品迁移和 runner 切换已经完成。

---

## 二、真实 `oxlint --type-aware` 全量干跑实测（`1.85s`）

临时构造一份 100% 镜像 [`vendor/dsh/.oxlintrc.json`](../../../../vendor/dsh/.oxlintrc.json)（`categories.correctness: "off"` + ~65 条 `typescript/*` `typeAware: true` + 8 条 `sonarjs/*` + 10 条 `@stylistic/*` 含 `max-len: 140`）的配置，用 `vendor/dsh/node_modules/.bin/oxlint` 在只读模式下扫描本仓：

### 2.1 产品包 `packages/{cabinet-core,dsh-smart-assistant}/src/`（`103` 文件 · 耗时 `1.85s` · 总计 `1,749` 条）

| 分桶 / 领域 | 总诊断 | 可 `--fix` `@stylistic` | `@stylistic/max-len` (>140) | `sonarjs` | `typescript/*` & core | 高价值真实缺陷与高频项 |
|---|---:|---:|---:|---:|---:|---|
| **`cabinet-core`（51 文件）** | **134** | 17 | 24 | 5 | 88 | **0 `no-floating-promises` / 0 `no-explicit-any` / 0 `no-deprecated`**；主要是 `58` `no-non-null-assertion`、`9` `no-unnecessary-condition`、`6` `no-misused-spread`、`5` `sonarjs/duplicates-in-character-class`（正则表达式字符类重复字符）、`5` `no-unsafe-assignment`、`2` `only-throw-error` |
| **`dsh-smart-assistant` Host + 入口（26 文件）** | **353** | 56 | 28 | 1 | 268 | **`31` 处 `typescript/no-deprecated`**（见下表）、`125` `no-unnecessary-condition`、`25` `no-non-null-assertion`、`21` `no-confusing-void-expression`、`18` `no-unnecessary-type-assertion`、`16` `require-await`、`8` `no-unsafe-member-access`、`7` `no-base-to-string` |
| **`dsh-smart-assistant` Client（26 文件）** | **1,262** | 716 | 201 | 1 | 344 | 占全包 **72%**：历史压行留下的 `366` `indent` + `242` `member-delimiter-style` + `62` `semi` + `45` `arrow-parens`（均可 `--fix`）；`216` `no-confusing-void-expression`、`55` `no-unnecessary-condition`、`31` `no-non-null-assertion`、`8` `no-unsafe-member-access`、`6` `use-unknown-in-catch-callback-variable`、`3` `no-unsafe-return`；**实抓 1 处真冗余分支**：[`matter-cards.ts:223`](../../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L223) `kind === 'dispatched' ? 'running' : 'running'`（`sonarjs/no-all-duplicated-branches`） |
| **合计（103 文件）** | **1,749** | **789** | **253** | **7** | **700** | 自动 `--fix` 可直接消化 ~45%（789 条） |

#### 31 处 `typescript/no-deprecated` 逐点明细（Host 层）
- **30 处来自上游 [`session/src/index.ts`](../../../../vendor/dsh/packages/core/session/src/index.ts#L772-L779) 已标 `@deprecated` 的 `ownEvents()` / `snapshotEvents()`**：
  - `src/host/brain-hooks.ts`（8 处 `ownEvents`）
  - `src/host/growth-coordinator.ts`（6 处 `ownEvents`）
  - `src/host/service.ts`（4 处 `ownEvents`）
  - `src/host/roster-bridge.ts`（4 处 `ownEvents`）
  - `src/host/routes/brain-routes.ts`（2 处 `ownEvents` + 2 处 `snapshotEvents`）
  - `src/host/seat-lifecycle.ts`（2 处 `ownEvents`）
  - `src/host/routes/state-and-seat.ts`（2 处 `ownEvents`）
  - **处置权威口径**：核查 [`vendor/dsh` `2026-09-09` Note](../../../../vendor/dsh/.agents/notes/implemented/architecture/2026-09-09-deprecate-synchronous-session-event-reads.md)——“现有逻辑可暂不迁移，但禁止新增调用；生产代码保留的既有读点须写明行级 `// oxlint-disable-next-line typescript/no-deprecated -- <reason>`”。因此在 `ts-01` 清债时：能顺手改用增量事件或 `session.log` 投影的优先改掉，暂不改的按上游惯例挂带原因的行级豁免；**测试集**（`tests/**/*.{ts,tsx}` 命中 12 处）按上游 `.oxlintrc.json` 在测试 override 放行 `snapshotEvents`/`eventAt`/`ownEvents` 三个名称，其余弃用 API 继续拦截。
- **1 处来自 Node `dns.lookup` 的 `verbatim` 选项**：`src/host/ifc-hooks.ts`（改用 `order: 'verbatim'` 或 `'ipv4first'` 即可直接消除）。

### 2.2 踩出的隐藏基础设施坑：`tests/` 下的根 `tsconfig.json` 查找盲区
- 实测 `oxlint --type-aware tests/` 时（耗时 `2.66s` / `74` 文件），即便手动传 `--tsconfig tsconfig.test.json`，`oxlint-tsgolint` 按文件向上默认查找并解析 `tsconfig` 时，由于当前根 [`tsconfig.json`](../../../../tsconfig.json) 写了 `"include": []` 且**没有 `"references"`**（而 [`tsconfig.test.json`](../../../../tsconfig.test.json) 放在根目录又未接入根 Solution Graph），导致 `tsgolint` 将测试里的被测符号判成 `error` 型，瞬间爆出 **`7,816` 条假 `no-unsafe-{call,member-access,assignment,argument,return}` 告警**（其中 84 处 `max-len`、117 处可 `--fix` 风格、2 处真 `no-floating-promises`、1 处 `sonarjs/no-identical-functions` 为真实信号）。
- **修法**：在 `ts-01` 把根 `tsconfig.json` 改成 Solution Root（`"files": []` + `"references"` 覆盖子包/测试/脚本配置，或为 `tests/tsconfig.json` 提供就近继承），让 `oxlint --type-aware` 不依赖人工传 `--tsconfig` 即可正确绑定 `tests/` 类型图。

---

## 三、真实 `jscpd` 克隆扫描清单（`60 tokens / 6 lines / mild`）

> ⚠️ **必踩陷阱预警**：绝不能在 `.jscpd.json` 或 `.oxlintrc.json` 里写 `**/lib/**`！本仓既有编译输出 [`packages/dsh-smart-assistant/lib/`](../../../../packages/dsh-smart-assistant/package.json#L35)，也有源码目录 `checks/eval/lib/` 和 `tools/dev/lib/`。写 `**/lib/**` 会静默跳过这两组维护脚本库。必须精确写 `packages/dsh-smart-assistant/lib/**`！

| 扫描域 | 克隆数 | 重复行 / 占比 | 精确位置清单 |
|---|---:|---:|---|
| **`cabinet-core/src/`** | **9** | 96L | `growth/proposals.ts:419-432↔451-464`(14L)、`growth/telemetry.ts:104-112↔122-130`(9L)、`knowledge/catalog.ts:205-212↔index-engine.ts:115-123`(8L)、`knowledge/catalog.ts:380-393↔412-425`(14L)、`roster/pack.ts:457-472↔539-554`(16L)、`roster/pack.ts:479-488↔563-573`(10L)、`roster/rotation.ts:206-212↔424-429`(7L)、`roster/rotation.ts:225-234↔274-284`(10L)、`verify/reader.ts:101-116↔323-336`(16L) |
| **`dsh-smart-assistant/src/host/`** | **16** | 158L | `dispatch-coordinator.ts` 3 处（989-1003↔1420-1434 15L、1006-1024↔1437-1456 19L、1267-1278↔1312-1323 12L）、`seat-lifecycle.ts` 3 处（398-411↔570-583 14L、411-429↔583-601 19L、444-457↔612-625 14L）、`roster-bridge.ts` 3 处（409-419↔routine-coordinator.ts:402-412 11L、491-497↔507-513 7L、655-662↔739-746 8L）、`routes/brain-routes.ts` 2 处（128-134↔184-190 7L、158-164↔workflow-routes.ts:18-24 7L）、`routes/growth-routes.ts` 1 处（52-59↔81-88 8L）、`routes/state-and-seat.ts` 1 处（476-482↔566-572 7L）、`growth-coordinator.ts` 1 处（795-803↔867-875 9L）、`ifc-hooks.ts` 1 处（310-318↔366-374 9L）、`verify-tool.ts` 1 处（178-186↔574-582 9L） |
| **`dsh-smart-assistant/src/client/`** | **0** | 0L | 零克隆（仅 `packages/` 合计 **`25` 处 / `254L / 0.77%`**） |
| **`checks/` + `tools/` + `probes/`** | **18** | `199L / 0.82%` | `checks/release/*-smoke.mjs` **14 处**（`bootstrap-guards-smoke`/`standalone-smoke`/`pack-parity`/`install-resilience-smoke`/`compat-matrix`/`install-parity`/`release-smoke`/`upgrade-smoke`/`web-install-smoke`/`pnpm-matrix` 共享 smoke 启动/pack 样板）、`probes/cdp/frozen-journeys-core.mjs:240-263↔ux-walk-dirty-seed.mjs:333-356`(24L)、`probes/cdp/webui-shots.mjs:303-311↔466-473`(9L)、`tools/dev/dev-probe-core.mjs` 2 处（403-412↔442-451 10L、442-451↔590-599 10L） |

---

## 四、6 项上游程序/结构门禁实盘盘点与既有门禁盲区

### 4.1 6 项上游门禁逐项对照

| 上游门禁 | 本仓现状与真实缺口 | 改造成本 |
|---|---|---|
| ① `verify-plugin-entry-exports` | [`architecture-boundary.mjs`](../../../../checks/gates/architecture-boundary.mjs#L117-L132) 已查“含 `name`/`inject`/`apply` 且无 `export default`”，但**未禁止导出额外值**。实盘核查：<br>• [`src/index.ts`](../../../../packages/dsh-smart-assistant/src/index.ts#L41-L61)：除 Loader 四件套与继承 `Service` 的 `CabinetHostService` 外，额外值导出了 `installIfcHooks`、`installBrainHooks`、`installGrowthCoordinator`、`CabinetGrowthCoordinator`（普通 class，非 `Service` 子类）、`installVerifyTools`、`formatCabinetDiagnostics`、`installDiagnosticsCommand` 及 11 个 `observability.ts` 符号；<br>• [`src/roster.ts`](../../../../packages/dsh-smart-assistant/src/roster.ts#L14-L15)：额外值导出了 `registerCabinetRoutes`；<br>• [`src/client/index.ts`](../../../../packages/dsh-smart-assistant/src/client/index.ts#L81)：多返回了全仓零消费的 `readerPrimitives`。全仓 grep 证实：**唯一外部消费者是 [`tests/host/observability.spec.ts:17`](../../../../tests/host/observability.spec.ts#L17)**（从 `index.ts` 导入 observability 符号），其余只引 `CabinetHostService`/`CabinetRosterService`/type-only 或 `* as`。 | **极低**：改 1 处测试直接从 `src/host/observability.ts` 导入即可 **0 历史债务**清空！ |
| ② `verify-no-unknown-casts` | 尚未落地。实盘统计 `as unknown` / `<unknown>` 全仓仅 **`105` 处**：产品包 `47` 处（28 文件，最高 `pack.ts` 5、`cards.ts` 5、`seat-lifecycle.ts` 4），测试树 `58` 处（19 文件，最高 `cabinet-routes.spec.ts` 9）。 | **极低**：用 AST 词法 SHA-256 指纹基线直接冻结 `105` 处，只减不增 |
| ③ `verify-node-next-types` | 尚未落地。刚在隔离临时目录用 `moduleResolution: "NodeNext"` 编译外部消费 `packages/dsh-smart-assistant/lib/{index,roster}.d.ts` **直接 PASS（exit 0）**。 | **极低**：接入门禁零历史改造 |
| ④ `verify-export-jsdoc` | 尚未落地。按上游 `restrictedPackages` 语义（本包 `exports` 未暴露 `./src/*`），仅检验 `src/index.ts` 与 `src/roster.ts` 公开值导出，并豁免 `name`/`inject`/`Config`/`reusable`/`apply` 协议槽。 | **极低**：仅需检查极少数对外导出 |
| ⑤ `verify-client-domain-graph` | 尚未落地。若将 `src/client/chrome/` 作为共享契约层（或演进为 `contract/`），全 `src/client/` 仅 **`3` 条跨域边**：`home/source-linked-reader.ts:5` → `../hub/markdown-safe`，`reader-tab.ts:8-9` → `./home/{reader-model,source-linked-reader}`。 | **极低**：`ts-01` 即可顺手清零那 3 条边 |
| ⑥ 语言纪律（零新增 `.mjs`）闭集守卫 | 尚未落地。目前无法机械阻止新功能再开 `.mjs` 脚本或 `.test.mjs`。 | **低**：冻结存量闭集 + 永久例外，当天止血 |

### 4.2 既有门禁与配置的 `.mjs` 硬编码盲区 + `devDependencies` 差集
1. **门禁与车道硬编码盲区**：
   - [`checks/verify/run.mjs:143`](../../../../checks/verify/run.mjs#L143)：`probeFiles` 只扫描 `walk(..., ['.mjs'])`（`ts-01` 须改为 `['.mjs', '.ts']`）；
   - [`checks/verify/run.mjs:196`](../../../../checks/verify/run.mjs#L196)：`runtimeTsconfigProblems` 硬编码读取 `tools/dev/dsh.mjs`（`ts-01` 须支持 `.ts` 回退或路径兼容）；
   - [`checks/verify/run.mjs:258-259`](../../../../checks/verify/run.mjs#L258-L259)：`dshHomeInheritanceProblems` 只扫描 `tools`/`probes` 的 `['.mjs']`（须同时扫描 `['.mjs', '.ts']`）；
   - [`checks/test/lanes.mjs:291`](../../../../checks/test/lanes.mjs#L291)：`checks` 车道硬卡 `!String(rel).endsWith('.test.mjs')`（`ts-01` 放宽为 `.test.mjs` 或 `.test.ts` 以兼容渐进迁移，同时 `spec` 补 `.spec.tsx`；`ts-03` 再收紧为仅 `.test.ts`）；
   - [`checks/gates/build-freshness.mjs`](../../../../checks/gates/build-freshness.mjs#L219-L338)（Gate 7b）与 [`checks/gates/composition.mjs`](../../../../checks/gates/composition.mjs#L586-L619)（Gate 8d）：`ts-02` 切换 `*.module.css` 与 `PLATFORM_MODULES` 时需同步升级（8d 须扫描 `.css` 中 `--dsw-*` 与禁 `[class*="..."]`）。
2. **`devDependencies` 差集与错位**：
   - **根 `package.json` 缺少**：`oxlint`（`1.81.0`）、`oxlint-tsgolint`（`7.0.2001`）、`eslint-plugin-sonarjs`（`^4.2.0`）、`@stylistic/eslint-plugin`（`^5.10.0`）、`jscpd`（`^5.1.2`）；`ts-02` 需补 `lightningcss`（`^1.33.0`）、`vite-tsconfig-paths`（`^6.1.1`）；
   - **在子包而不在根（错位）**：`tsdown`（`^0.22.2`）、`@vitest/coverage-v8`（`4.1.11`）、`@types/react`（`~18.3.1`）、`@types/react-dom`（`18.3.7`）装在 `packages/dsh-smart-assistant/package.json` 而未装在根；且根 `vitest`（`^4.1.8`）与 `vendor/dsh` / `@vitest/coverage-v8`（`4.1.11`）版本微差，根 `react`（`^18.3.1`）与子包（`^18.2.0`）微差。

---

## 五、本仓 5 个本地适配槽位（Slot 1–5）与全仓闭集例外表

| 槽位 | `ai_dsh_assitant` 本地填实内容 |
|---|---|
| **Slot 1 — 双包拓扑与外部入口** | 保持 `packages/cabinet-core/`（`private: true`，零 `@deepseek-ai/*`）+ `packages/dsh-smart-assistant/`（双 Node 入口 `src/index.ts`=`cabinet-host` / `src/roster.ts`=`cabinet-roster` + Browser Client `src/client/index.ts`）。受外部寻址/独立分发约束的只有 `packages/dsh-smart-assistant/bootstrap.mjs`（随 `_dist/` 独立发布）。 |
| **Slot 2 — 构建产物与发包边界** | `<pack>/lib/**` 早已全在 `.gitignore` 且不入库；构建产物自闭性由 Gate 7（scratch 字节比对）与 Gate 12（零 `cabinet-core` 泄漏、发布闭合、`@deepseek-ai/*` 具名导入运行时存在）双守卫，`NodeNext` `.d.ts` 已直接通过；`ts-02` 仅把 `tsdown.config.ts` 从 `iife` 升为 `cjs` + `lightningcss` 并拆 `tsconfig.{host,client}.json`。 |
| **Slot 3 — 测试与基线迁移** | 100% Vitest 4（0 份 `node:test`）；`vitest.config.ts` 已具 `pool: 'forks'` 与 React alias，需补 `--no-webstorage` 与根 `tsconfig.json` `references` 修复 `tests/` tsgolint。保持本仓 ADR（绝不设 Tier B 行覆盖率 KPI、禁 retry）；17 份 `.mjs` 测试已是 Vitest 语法，改后缀无重写风险。 |
| **Slot 4 — 闭集例外登记台账** | 见下表：仅 **3 项永久闭集例外**（Class C `bootstrap.mjs`、Class C `tools/dev/dev-tab-diag/{index,client}.js`、Class B `tools/dev/*.sh`）+ **2 项带退场条件的临时过渡**（存量 `80` 脚本 `.mjs` 与 `17` 测试 `.mjs`，由 `ts-03` 全量核销），当天锁死全仓零新增 `.mjs`。 |
| **Slot 5 — 治理与立卡流程** | 遵循本仓 `_backlog/` 规则（6 位 `YYMMDD` 命名、活卡 `可关闭：否`、`## 切片台账`、Gate 13–16 守卫、改源码前先锁卡、收口按 `owner-first` 决定是否沉淀 `notes/`，且绝不让 `docs/` 回链 `_backlog/`）。 |

### 全仓合法非 TS 闭集例外台账

| 例外项 | 精确路径 / 范围 | 类别 | 为何不能走标准 TS + `tsx`/构建链（硬约束证明） | 替代护栏 | 退场触发条件 |
|---|---|---|---|---|---|
| **永久 #1** | `packages/dsh-smart-assistant/bootstrap.mjs`（`711L`） | 永久 · Class C | 随 `_dist/` 独立交付给外部终端用户，在无本仓 `node_modules` 与无 `tsx` 的桌面环境下由裸 `node` 执行；且是 `pnpm release-smoke` / `install-parity` 消费的独立部署包装器 | `tsconfig.scripts.json` `checkJs` + `tests/checks/bootstrap-and-release.test.mjs` + `checks/release/*-smoke.mjs` | 永久保留，除非 DSH 自身分发体系废弃独立部署脚本 |
| **永久 #2** | `tools/dev/dev-tab-diag/{index,client}.js`（`478L`） | 永久 · Class C | 定位为跨多个 DSH 仓复用的 dev-only 零构建诊断黑匣子（独立 `package.json`，不经 `tsdown` 编译直接以 `--patch` 挂载） | `tests/checks/dev-tab-probe.test.mjs` 契约单测 + `pnpm dev:probe` 跨源对账 | 永久保留，除非该工具独立发包构建 |
| **永久 #3** | `tools/dev/{env,prepare,setup,start}.sh`（4 个 `.sh`） | 永久 · Class B | POSIX shell 语义要求（`env.sh` 须在交互式 shell `source` 注入 `DSH_HOME` 与拦截裸 `dsh` 别名；`prepare.sh` / `setup.sh` 负责无依赖前置引导与子模块准备） | `checks/gates/safety-isolation.mjs`（Gate 9/10）+ `pnpm verify` | 永久保留 |
| **过渡 #4** | 存量 `tests/` 内 `17 .mjs`（16 `tests/checks/*.test.mjs` + `tests/composition/built-esm.e2e.mjs`） | 临时 · 过渡期 | 历史遗留后缀（内部均已用 `vitest`），因 `checks/test/lanes.mjs:291` 硬编码 `.test.mjs` 而滞留 | `checks/test/lanes.mjs` + 零新增 `.mjs` 守卫禁止第 18 份出现 | **`ts-03` Phase 3A**：`lanes` 放行并全量改 `.ts` 后立即删除此项 |
| **过渡 #5** | 存量 `checks/`(41) · `tools/`(24) · `probes/`(15) 共 `80 .mjs`（含 2 份 `.d.mts`） | 临时 · 过渡期 | 2.4 万行工程脚本分批切入 `tsx` 与 `strict` 类型系统，避免与产品清债/Client 重构混在同一巨型 diff | 零新增 `.mjs` 守卫 + `tsconfig.scripts.json` + `tsconfig.scripts.strict.json` 渐进纳管 | **`ts-03` Phase 3A/3B**：全量迁 `.ts` 并退役 2 份 `.d.mts` 后核销 |
