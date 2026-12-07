---
topic: 对齐 vendor/dsh 的 TypeScript 工程纪律本质、核心机理与本仓 ADR 核查
intent: 消化并沉淀与 vendor/dsh（dsh-v0.2.2-rc.5）对齐的本质目的、R1–R8 硬规矩、结构性反膨胀机制、Node 24 运行时边界，并完成对 ai_dsh_assitant 既有 rejected/implemented notes、triggers.md 与文档宪法的三步合规核查
---

# 对齐 `vendor/dsh` 的 TypeScript 工程纪律本质、机理与本仓 ADR 核查

> 权威基准：钉住的上游宿主 [`vendor/dsh`](../../../../vendor/UPSTREAM.md)（tag `dsh-v0.2.2-rc.5` @ `9c2670d3bce5275e0d1610272958121af87787bb`）。
> 跨仓源参：`ai_dsh_bsimulation` 调研 `2026-12-07-typescript-alignment-with-vendor-dsh` 与四卡方案（`ts-01`→`ts-04`）。

---

## 一、挖透本质：做这件事到底解决哪 4 个根本问题？

把这套治理工程仅仅理解成“改后缀名”或“装一个 linter”，会完全看错它的优先级。对任何长寿命 DSH 插件仓（尤其是多 Agent 协同维护 + 持续升级 `vendor/dsh` 钉位的仓库），它解决的是 **4 个互锁的工程失血根因**：

### 1. 终结“语言分层双轨制”与“无边界例外漂移”
- **上游真实做法**：[`vendor/dsh/package.json`](../../../../vendor/dsh/package.json) 与各目录并非“产品代码写 TS、维护脚本随手写 `.mjs`”。上游 `packages/` 为 `99.3%` TS/TSX，`scripts/` 有 `385 .ts + 2 .mts`（`94.8%` TS，统一由 `tsx` 执行），全仓测试 100% 跑在 Vitest 4。
- **为什么重要**：在本仓里，真正承载高频演进安全边界的是 `checks/`（16 条精兵门禁与 `eval/`、`release/` 烟测）、`tools/`（`dsh.mjs` 启动、构建路径、hook 安装）和 `probes/`（CDP 旅程、几何走查、会话诊断）。如果这些文件长期停留在 `.mjs` + `noImplicitAny: false`，它们就天然处于 `oxlint` 类型感知检查和完整严格 `tsconfig` 射程之外，成为全仓最容易藏隐式 `any` 漂移的盲区。
- **唯一合法的非 TS 例外只有 3 类物理边界（Class A / B / C）**：
  - **Class A（依赖安装前自举）**：在 `pnpm install` 完成前必须运行，如 `vendor/dsh/scripts/install-lefthook.mjs`（`postinstall`）；
  - **Class B（外部工具或 OS 硬锁定）**：如 POSIX `source` 注入环境的 `*.sh`（本仓 `tools/dev/env.sh` 等 4 个脚本），或底层同步 `require()` 加载的 `.cjs` reporter；
  - **Class C（脱离仓库构建链的独立分发文件）**：直接拷贝到用户独立目录或独立零构建包运行的脚本（如本仓随 `_dist/` 独立交付的 [`packages/dsh-smart-assistant/bootstrap.mjs`](../../../../packages/dsh-smart-assistant/bootstrap.mjs) 和跨仓零构建黑匣子 [`tools/dev/dev-tab-diag/`](../../../../tools/dev/dev-tab-diag/package.json)）。
- **四类常见伪借口直接判否决**：①“脚本写 `.mjs` 启动快”（上游 385 个 `.ts` 脚本通过 `tsx` 和无类型 staged lint 保持秒级）；②“type-aware / sonarjs / stylistic 规则太多太严”（`oxlint` Go 后端 `tsgolint` 全量仅耗时 1–4 秒，正确做法是全开规则 + 存量精确基线只减不增，绝不阉割规则）；③“加 JSDoc + `checkJs` 就够了”（`checkJs` 默许隐式 `any`、不支持 `.tsx` 也不支持 Cordis `declare module` 合并）；④“手写 `createElement` + 字符串 CSS 比 JSX + CSS Modules 简单”（DSH `PLATFORM_MODULES` 已内置 `react/jsx-runtime`）。

### 2. 补齐 `tsc` 抓不到的“运行期高危缺陷 + 秒级双速闭环”
- `tsc --noEmit` 只管类型系统自洽，不管 **丢 Promise 未 await（`no-floating-promises` / `no-misused-promises`）**、**调用已弃用宿主 API（`no-deprecated`）**、**不安全成员/返回（`no-unsafe-*`）**、**`this` 丢失（`unbound-method`）**、**重复/恒真死分支（`sonarjs/*`）**，也不管风格一致与防压行（`@stylistic/*`）。
- [`vendor/dsh/.oxlintrc.json`](../../../../vendor/dsh/.oxlintrc.json)（~65 条 `typescript/*` 含 `typeAware: true` + 8 条 `sonarjs/*` + 10 条 `@stylistic/*`，测试集放宽 5 条断言常见写法 + 3 个会话历史只读弃用白名单）与 [`vendor/dsh/.oxlintrc.staged.json`](../../../../vendor/dsh/.oxlintrc.staged.json)（仅改 `typeAware: false` 供 `pre-commit` 秒级 `--fix`）形成**不降规则质量的高速闭环**：`pre-commit` 秒级挡住风格与语法明显错误、`pre-push` 守住 `typecheck`、CI / `pnpm lint` 全量跑 `typeAware: true`。

### 3. 用“结构性防膨胀 5 件套”取代容易引发 Goodhart 效应的“死行数/字符帽”
- 实证统计 `vendor/dsh` 全仓零 `max-lines` 限制（包源码 `p50=98L`、`p90=428L`、`>400L` 占 11.3%）。上游靠 **5 道结构防线** 防止大泥球：
  1. [`verify-client-domain-graph.ts`](../../../../vendor/dsh/scripts/verify-client-domain-graph.ts)：Client 目录严格 `0: contract/ ← 1: <domain>/（严禁跨兄弟域互调） ← 2: apply.ts / index.ts`，兄弟域无法互相拉工具函数，天然长不出万能胶水；
  2. [`verify-plugin-entry-exports.ts`](../../../../vendor/dsh/scripts/verify-plugin-entry-exports.ts)：函数插件入口仅导出 Loader 消费字段（`name`/`inject`/`Config`/`apply`）及需被跨包继承的 Cordis `Service` / `Error`，禁 `export default`，倒逼内部实现下沉且禁止外部测试/模块绕过 Loader 耦合内部函数；
  3. `@stylistic/max-len: 140`（忽略 URL/字符串/模板字面量）：堵死“把逻辑压缩进 200+ 字符超长单行”的视觉作弊；
  4. `*.module.css` + `lightningcss` + `data-plugin` HMR 自动回收：把动辄数万字节的 CSS 字符串物理移出 `.ts` 逻辑树，且对接 [`entry-lifecycle.ts`](../../../../vendor/dsh/packages/client/modules/src/client/entry-lifecycle.ts) `removeOwnedStyles(id)`；
  5. [`.jscpd.json`](../../../../vendor/dsh/.jscpd.json)（`minTokens: 60, minLines: 6, mode: mild`）：阻断多处复制粘贴式膨胀。
- **对比本仓切肤之痛**：本仓 V5 早期 Gate 7b 曾锁 Client `<= 3,000` 物理行数，结果倒逼出单行 728 字符压行与单行压缩 CSS；后来虽在 [薄宿主与结构防呆 Note](../../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 中把 Gate 7b 改造成“非空白字符 `<= 340,000` + `> 220` 字符行棘轮 + 样式独立模块”，消除了压行诱因，但仍残留历史压行（`client/` 有 395 行超 140 字符，最长达 211 字符）、`55.4 KiB` JS 模板字符串 CSS（[`theme-styles.ts`](../../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts)）与 `342` 处 `ce()`/`createElement()` 手写 DOM 胶水。

### 4. Tier A（全套语言与结构工程纪律）与 Tier B（逐文件 100% 行覆盖率）拆账
- **Tier A**：语言规矩（R1–R8）、双编译面、`oxlint` 全家桶、`jscpd`、6 项上游程序/结构门禁（`verify-plugin-entry-exports`、`verify-no-unknown-casts`、`verify-node-next-types`、`verify-export-jsdoc`、`jscpd`、`verify-client-domain-graph`）与零新增 `.mjs` 闭集台账。
- **Tier B**：`vendor/dsh` CI 要求的包源码逐文件 100% 覆盖率。**本文与全部 3 张卡明确只对齐 Tier A，绝不引入 Tier B 覆盖率 KPI**（原因见 §三 ADR 核查）。

---

## 二、Node 24 运行时边界与 DSH 全栈咬合 5 个关键技术事实

对照 [`vendor/dsh/.agents/notes/implemented/architecture/2026-07-29-dsh-source-launch-tsx-esm.md`](../../../../vendor/dsh/.agents/notes/implemented/architecture/2026-07-29-dsh-source-launch-tsx-esm.md)、[`vendor/dsh/tsconfig.json`](../../../../vendor/dsh/tsconfig.json)、[`vendor/dsh/packages/client/web/src/platform.ts`](../../../../vendor/dsh/packages/client/web/src/platform.ts) 与 [`vendor/dsh/packages/client/tsdown.client.ts`](../../../../vendor/dsh/packages/client/tsdown.client.ts)，插件仓必须守住以下 5 条不可绕过的硬技术点：

1. **Node 24 `node_modules/*.ts` 硬件拦截 + `tsx/esm` 双模边界**：Node 24+ 虽支持可擦除 `.ts` 原生运行，但对 `node_modules/` 下 `.ts` 硬抛 `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`；仓内脚本与源码调试统一走 `tsx` / `node --import tsx/esm`，安装态与裸包验证（如本仓 `tests/composition/built-esm.e2e.mjs` 和 `checks/release/release-smoke.mjs`）必须用纯 `node` 跑编译产物 `lib/*.js`。
2. **双编译面不可合并 + `"paths": {}` 外部清零**：Host（`@types/node` + Node Cordis `Context` 扩展）与 Client（DOM + Client `Context` 扩展如 `sessions`/`loader`）若放在同一个 `tsconfig` Program 中会冲突；且外部插件包的叶 `tsconfig.{host,client}.json` 必须显式清零 `"paths": {}`（否则继承 `vendor/dsh/tsconfig.base.json` 的 `@deepseek-ai/* -> vendor/dsh/packages/*/src` 会把上游源码拖入插件检查，应改为消费 `node_modules/@deepseek-ai/*/lib/types/`），Solution Root `tsconfig.json` 必须用 `tsc -b` 而非空跑 `tsc -p`。
3. **Browser Client `PLATFORM_MODULES` 闭集与 CJS `factory` 包装**：[`vendor/dsh/packages/client/web/src/platform.ts`](../../../../vendor/dsh/packages/client/web/src/platform.ts) 原生内置 `react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@deepseek-ai/cordis`、`zod`、`@tanstack/react-virtual`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-slots`、`@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-client-ui-dockkit`。Client 用 `jsx: "react-jsx"` 可直接通过 `factory(require)` 取用 `react/jsx-runtime`（零自造 `ce()`/`createElement()`）。本仓当前 [`tsdown.config.ts`](../../../../packages/dsh-smart-assistant/tsdown.config.ts) 仍用 `format: 'iife'` + `window.__ModuleLoader__.load(...)` 内手工调 `clientRequire`，尚未接入 `cjs` + `lightningcss`。
4. **`verify-export-jsdoc` 的真实 `restrictedPackages` 语义**：核查 [`vendor/dsh/scripts/verify-export-jsdoc.ts`](../../../../vendor/dsh/scripts/verify-export-jsdoc.ts) 源码，上游对未暴露 `./src/*` 的受限包仅校验 `manifest.exports` 对外可达导出并豁免 `name`/`inject`/`Config`/`reusable`/`apply` 协议槽，**绝不是逼每个内部文件手写 JSDoc**。
5. **Vitest 4 单实例 React + `--no-webstorage`**：当工作区并存 `vendor/dsh/node_modules` 时，根 `vitest.config.ts` 必须同时锚定 `react`/`react/jsx-runtime`/`react/jsx-dev-runtime`/`react-dom` 到统一单实例并传 `execArgv: ['--no-webstorage']`（防 Node 24 原生 WebStorage 遮蔽 `jsdom`）。本仓 [vitest.config.ts](../../../../vitest.config.ts#L111-L123) 已有 React alias，但尚缺 `--no-webstorage`（`jsdom` 下尤为关键）。

---

## 三、本仓 ADR 三步合规核查（决定哪些拿来、哪些绕行、哪些演进）

按 [`AGENTS.md`](../../../../AGENTS.md) 规则 3 与 [`_backlog/AGENTS.md`](../../../AGENTS.md) 核心铁律 4，逐条核对本仓全部现行 `docs/` 契约、`notes/rejected/`、`notes/implemented/` 与 `_backlog/triggers.md`：

| 已有裁决 / 禁区来源 | 核心裁决 | 与本轮 TS 对齐的兼容性与硬边界 |
|---|---|---|
| [`AGENTS.md`](../../../../AGENTS.md) 铁律 1 · [`vendor/UPSTREAM.md`](../../../../vendor/UPSTREAM.md) | `vendor/dsh/` 绝对只读，严禁修改任何文件或擅自升 pin | **100% 遵守**：绝不改 `vendor/dsh/`；`.oxlintrc.json` / `.jscpd.json` / 门禁逻辑只在本仓根或 `checks/` 镜像/改编，仅按需读取 `vendor/dsh/` |
| [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) · [`docs/testing.md` §八](../../../../docs/testing.md#L113-L124) | 拒绝行覆盖率 KPI（60.9% 行覆盖仅对应 25.2% 变异分）与 CI `retry: 2`；拒装重型外部 Eval 框架 | **硬约束**：本仓**只对齐 Tier A**，**绝不引入 Tier B（逐文件 100% 覆盖率）作为门禁或卡点**；保持 `vitest.config.ts` 仅输出报告不设覆盖率阈值，且保持全层 0 retry |
| [`notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`](../../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md) · [`_backlog/triggers.md`](../../../triggers.md#L17) · [`docs/policy.md` §二.5](../../../../docs/policy.md#L34) | 冻结脱离运行时缺陷类的纯文档/账本元门禁；暂不做 `doc-budgets.json` 逐文档词数硬门禁（除非 `docs/` 同类腐化重现） | **硬约束**：**不抄** `vendor/dsh` 的 `verify-doc-budgets.ts` 等纯文档词数门禁；新增结构门禁必须直接消灭真实代码/运行缺陷类并配 `tests/checks/` 负例红测，折入 [`checks/gates/`](../../../../checks/gates/README.md) 与 `checks/verify/verify-checks.mjs` |
| [`notes/implemented/process/2026-12-03-anti-drift-guardrails.md`](../../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) | 维持 16 条门禁编号骨架（不随意膨胀出空转门禁），新检查折入既有分组并接受 `wiring` 元门禁检验 | **对齐方案**：`ts-01` 的结构守卫分别折入既有 Gate 2（入口导出/Client 域图/未知断言棘轮）、Gate 6（语言闭集守卫与导出 JSDoc/`NodeNext` `.d.ts`）或 Gate 12，并全量接线 `verify-checks.mjs` + `v2-gates.test.mjs` |
| [`notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md`](../../../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md) · [`docs/policy.md` Gate 6/12](../../../../docs/policy.md#L14-L20) | `packages/cabinet-core` 零 `@deepseek-ai/*`；分发包运行期仅留 `yaml`，所有 `@deepseek-ai/*` 走 `peerDependencies` | **100% 遵守**：`oxlint` / `tsgolint` / `sonarjs` / `@stylistic` / `jscpd` / `lightningcss` / `vite-tsconfig-paths` **全部只装根 `devDependencies`**，零污染分发包 `dependencies` |
| [`notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`](../../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md) · [`docs/policy.md` Gate 3](../../../../docs/policy.md#L11) | 严禁自绘平行 UI 壳，保留原生 `ui-sidebar`，保持 `src/client/` 极薄槽位贡献 | **硬约束**：`ts-02` 迁 `.tsx` + `*.module.css` **严格保持 UI/UX 行为与 DOM/槽位契约等价**，禁止借重构扩张平行 UI 壳 |
| [`notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md`](../../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) | 确立 Gate 7b 非空白字符 `<= 340,000` + `>220` 行宽棘轮 + `theme-styles.ts` 独立可读样式 + 单主权 | **分阶段演进**：`ts-01` 不改 Gate 7b 形态；`ts-02` 在 `verify-client-domain-graph` 清零、`@stylistic/max-len: 140`、`*.module.css` 与 `jscpd` 就位后，先立后废把 Gate 7b 从字符帽/单文件样式规则演进为 `PLATFORM_MODULES` 纯度 + CSS Modules 卫生守卫，并就地更新该 Note 与 `docs/policy.md` |
| [`notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md`](../../../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md) | 警惕 `tsdown` `dts: { eager: true }` 4GB OOM；`lib/` 构建后自闭内联 `cabinet-core` | **硬约束**：`ts-02` 若切双编译面 `tsc -b` + `tsdown`，必须实测 `dts: { resolve: ['cabinet-core'] }`（或先 `tsc -b` 发射声明再由 `tsdown` 打包 JS）不触发 OOM 且通过 Gate 12 `selfContainmentProblems` & `publishedClosureProblems` |
| [`notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md`](../../../../notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md) · [`vendor/dsh` `2026-09-09` Note](../../../../vendor/dsh/.agents/notes/implemented/architecture/2026-09-09-deprecate-synchronous-session-event-reads.md) | 0.2.2 已切主路径，但测试/Host 内仍有 `ownEvents()` / `snapshotEvents()` 同步历史读 | **精准处置**：遵循上游 `2026-09-09` Note——测试集 `.oxlintrc.json` 允许 `snapshotEvents`/`eventAt`/`ownEvents`（其余弃用 API 仍报错）；Host 30 处读点优先替换或按现有未迁移规则标注行级 `// oxlint-disable-next-line typescript/no-deprecated -- <reason>`，禁关全仓 `no-deprecated` |
| [`notes/implemented/process/2026-11-30-note-intake-owner-first.md`](../../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md) | 卡片去向默认 `none`；持久决定才写 Note 并挂回活文档 | **治理遵循**：`ts-01` / `ts-02` 主要决定权衡在收口时评估是否落 1 篇或就地更新既有 Note，`ts-03` 机械收敛默认 `none` |
