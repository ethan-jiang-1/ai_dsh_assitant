# Agent Note: 把绿灯后退化为黄/红的漂移根因固化为机械门禁

Status: implemented

## Problem

仓库曾多次到达全绿后，又在日常开发中悄然退化：

1. 旧收口卡在切片台账仍留「待推进」时被误标为可关闭并移走，遗留私域 `FakeAgent` 与 `ctx.provide` 假对象从此脱离台账视野；
2. `tsconfig.scripts.json` 用 `exclude` 豁免了仍引用过时静态路径的维护脚本，导致脚本长期躲过 `--noEmit`；
3. 客户端与文档陆续出现「表面绿但事实漂移」：入口文件注释行预算、`vendor/UPSTREAM.md` 裸 override 计数、`docs/contracts/product.md` 覆盖台账双向差异、随包分发的 `packages/dsh-smart-assistant/README.md` 引用内部台账名词、前端用 `err.message` 正则猜后端错误语义。

这些问题单独出现时代码评审与既有门禁都不会报错，但累积数轮后就会让仓库从低摩擦可接手重新滑回需要多次猜测的状态。

## Decision

把「写着写着漂回黄/红」的每一类常见根因直接折进既有 `checks/verify/` 精兵门禁，而不是增加额外手工流程或另立新文档权威（[门禁总表](../../../docs/policy.md) 维持 16 条编号，每项扩充均在 `tests/checks/v2-gates.test.ts` 配负例测试）：

| 漂移类 | 机械门禁归属 | 阻断条件 |
|---|---|---|
| 未完结切片提前结卡 | 门禁 15（[`checks/gates/docs-collab.ts`](../../../checks/gates/docs-collab.ts)） | issue 卡若标为已落地/已结或「可关闭：是」，但「切片台账」仍含「待推进 / 进行中 / 待落地 / 阻塞」行，直接报错 |
| 随包 README 引用内部台账 | 门禁 14（[`checks/gates/docs-collab.ts`](../../../checks/gates/docs-collab.ts)） | `packages/dsh-smart-assistant/README.md` 出现内部台账关键词直接失败 |
| 私域 `FakeAgent` / `ctx.provide` 回潮与前端错误正则猜字符串 | 门禁 2（[`checks/gates/architecture-boundary.ts`](../../../checks/gates/architecture-boundary.ts)） | `tests/` 全仓禁止 `FakeAgent` / `makeFakeAgent` 及 `ctx.provide('tools'\|'agents'\|'systemPrompt', ...)`；`src/client/` 禁止用正则匹配后端错误文言，强制走结构化 `forbiddenReason` / `CabinetApiError` |
| 脚本型 tsconfig 豁免逃逸 | 门禁 6（[`checks/gates/resolution.ts`](../../../checks/gates/resolution.ts)） | `tsconfig.scripts.json` 出现非空 `exclude` 即红 |
| 客户端脚本安全与样式卫生 | 门禁 7b（[`checks/gates/build-freshness.ts`](../../../checks/gates/build-freshness.ts)） | `src/client/index.ts` 只允许纯 ESM 协议导出；AST 强制客户端非相对导入收口至 11 项 `CLIENT_PLATFORM_MODULES`，触达 `src/core` 的导入（相对或别名）仅允 `import type`、禁 `theme-styles.ts` / `*.styles.ts`、CSS Modules 单行 `<= 320` 且零 `!important` / `[class*=]` |
| override 台账单向盲区与上游计数漂移 | 门禁 8（[`checks/gates/composition.ts`](../../../checks/gates/composition.ts)） | `cordis.patch.yml` 裸 override 与 `docs/contracts/product.md` 覆盖表双向互验；若 `vendor/UPSTREAM.md` 写明条数须与实际相等 |
| 仓根目录蔓延 | 门禁 11c（[`checks/gates/commit-safety.ts`](../../../checks/gates/commit-safety.ts)） | 由 `git ls-files --cached --others --exclude-standard` 推出的仓根目录不在 `ROOT_DIRECTORY_OWNERS` 闭集内即红；已登记但无入库文件的根目录同样报红——新增/删除会进 git 的仓根目录须人类同意后同改动登记 |
| 先改后立卡与高爆面漏验证 | 过程纪律 + 可选本地 hook（[`AGENTS.md`](../../../AGENTS.md)、[`.agents/skills/pre-push-evidence/SKILL.md`](../../../.agents/skills/pre-push-evidence/SKILL.md)、[`tools/maintenance/install-hooks.ts`](../../../tools/maintenance/install-hooks.ts)） | 跨层/多文件治理工作硬性要求先立卡后改第一行源码；`pnpm install-hooks -- --install` 提供可选 `.git/hooks/pre-push` 自动拦停 `typecheck && verify:fast` 并按改动面给出补充验证/严格执行 |
| 绿灯余量见底却无预警与归档前漏查 | 门禁 7b 构建自检 + 收口快检（[`checks/gates/build-freshness.ts`](../../../checks/gates/build-freshness.ts)、[`.agents/skills/semantic-drift-audit/SKILL.md`](../../../.agents/skills/semantic-drift-audit/SKILL.md)） | Gate 7b 通过 `new Function` 与产物 AST 校核 `lib/client/index.js` 单一 `window.__ModuleLoader__.load` 形态与 `require(...)` 闭集；阶段收口前强制走完 60 秒语义漂移自检清单 |
| 维护脚本缺失方法/隐式 `any` 逃过静态检查 | 统一全严格 `tsconfig.scripts.json` + [`probes/cdp/frozen-journeys-core.ts`](../../../probes/cdp/frozen-journeys-core.ts) `FrozenCdpPage` | `checks/`、`tools/`、`probes/` 全部收敛严格 `.ts`，[`tsconfig.scripts.json`](../../../tsconfig.scripts.json) 继承 `tsconfig.base.json` 全部 `strict` 选项并以 `checkJs` 纳管 `bootstrap.mjs`，随 `pnpm typecheck` 统一校验（过渡期子集已退役） |
| 门禁变弱不留痕（探针消失 / 整门退役） | 保护地板（[`tests/checks/protection-floor.test.ts`](../../../tests/checks/protection-floor.test.ts) + [`checks/verify/gates.baseline.json`](../../../checks/verify/gates.baseline.json) + [`tools/maintenance/gate-probes.baseline.json`](../../../tools/maintenance/gate-probes.baseline.json)） | `checks/verify/run.ts` 的门注册表与 `tools/maintenance/probe-gates.ts` 的探针表按**集合相等**与基线比对：删一条探针、加一条探针、整门退役都必须同改动改基线；抽取到 0 个目标即 fail-closed（P1 空语料律） |
| 弃用 API 抑制被复制传播 | 门禁 2 `deprecatedSuppressionProblems`（[`checks/gates/architecture-boundary.ts`](../../../checks/gates/architecture-boundary.ts) + [`checks/gates/deprecated-suppressions.baseline.json`](../../../checks/gates/deprecated-suppressions.baseline.json)） | 上游「存量可留、新增禁止」落成指纹棘轮：每处 `typescript/no-deprecated` 抑制按被抑制调用指纹记账，新增即红、迁移后须删陈旧条目，挪行与格式化不误报 |
| Lint 规则集被暗改 | 入口焊死（[`tests/checks/lint-config-fingerprint.test.ts`](../../../tests/checks/lint-config-fingerprint.test.ts)） | `.oxlintrc.json` 规范化（规则排序 + 严重度归一）后 SHA-256 钉死；`options.typeAware` 必须为真、`reportUnusedDisableDirectives` 不得 `off`；`.oxlintrc.staged.json` 必须 `extends` 根配置且不得自带 `rules` |

配套把 `tests/host/cabinet-host-and-roster.spec.ts` 与路由测试全量迁到 DSH 原生 `createRealCabinetHarness` / `mountAgentLoopTestDependencies` + 真实 `Agent`，清零全部遗留私 mock（部分取代 [`2026-11-30-dsh-test-ladder-adoption.md`](../testing/2026-11-30-dsh-test-ladder-adoption.md) 当时收窄保留 `FakeAgent` 的权宜取舍）；CI（[`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml)）补齐 `pnpm release-smoke`；`packages/dsh-smart-assistant/bootstrap.mjs` 识别工作区 `workspace:` 协议并切走 `pnpm pack`，消除直接对源码目录运行自举脚本时的隐形坏包。

## Alternatives considered

- **只在 `AGENTS.md` 或口头 review checklist 里加提醒，不扩充机械门禁**——否决。文档纪律在多轮迭代中已被证明挡不住「先留一条 exclude / 先关一张卡 / 先写个正则」的渐进退化。
- **把这些检查放进新的独立脚本或新增第 17 条门禁**——否决。独立脚本容易脱离日常 `pnpm check` 地板；延续先例（[测试阶梯落地](../../../docs/testing.md)）全部折入既有 16 条门禁并在 `checks/verify/run.ts` 接线，保持 `wiring` 元门禁零漏接。

## Consequences

任何开发者或维护 Agent 在后续提交中只要重新引入 `FakeAgent`、写 `ctx.provide('tools', ...)`、在 `tsconfig.scripts.json` 加 `exclude`、只改 `cordis.patch.yml` 不改 `product.md`（或反之）、绕过 `CLIENT_PLATFORM_MODULES` / CSS Modules 卫生边界、在发版 README 写内部台账指针、或在切片仍为「待推进」时提前写可关闭，都会在 `pnpm verify` 阶段当场红灯阻断，不再依赖人工体检才暴露。代价是每项防漂移检查都需在 `tests/checks/v2-gates.test.ts` 维持对应负例，后续重构台账表头或客户端错误规范时需同步更新对应门禁表达式。更根本的一条代价是：**门禁与其负控现在只能被显式删除**——删探针、退整门、关规则、加一处弃用抑制，都必须同改动修改对应基线文件，落进 diff 由人过目；「先关掉再说」从最省力的动作变成最扎眼的动作。唯一新增的日常摩擦是调 Lint 规则：任何规则增删改严重度都要同改 `tests/checks/lint-config-fingerprint.test.ts` 的指纹常量。

## Testing

- [`tests/checks/v2-gates.test.ts`](../../../tests/checks/v2-gates.test.ts) 为上述全部防漂移规则及 Gate 7b 结构纯净度 / `CLIENT_PLATFORM_MODULES` 校验新增真实负例/边界单测；
- [`tests/checks/install-hooks.test.ts`](../../../tests/checks/install-hooks.test.ts) 验证 `pnpm install-hooks` 的安装/检查/卸载、非托管 hook 保护、worktree `.git` 解析及沙箱执行 fail-closed 与严格模式；
- [`tests/host/cabinet-host-and-roster.spec.ts`](../../../tests/host/cabinet-host-and-roster.spec.ts) 等宿主机测试全量在真实 `Context` / `Agent` / `ToolRuntime` 上通过；
- [`tests/checks/bootstrap-and-release.test.ts`](../../../tests/checks/bootstrap-and-release.test.ts) 验证 `hasWorkspaceProtocol`；
- [`tests/checks/protection-floor.test.ts`](../../../tests/checks/protection-floor.test.ts) 用集合比对钉住 16 道门 + `wiring` 与当时登记的负控探针集合，并自带「解析不到目标即红」与双向新增/删除的负例（实测：删一条探针 → 红并点名；退役门 15 → 红并点名）；
- [`tests/checks/lint-config-fingerprint.test.ts`](../../../tests/checks/lint-config-fingerprint.test.ts) 钉住 `.oxlintrc.json` 指纹与 staged 配置的 `extends` 关系（实测：把一条规则改 `off` → 红；删 `extends` → 红）；
- `deprecatedSuppressionProblems` 的负例住 [`tests/checks/v2-gates.test.ts`](../../../tests/checks/v2-gates.test.ts)（新增抑制、重复计数、迁移留陈旧条目、挪行不误报、他规则不越界），实测新增一处抑制即由门 2 点名；
- 全量执行 `pnpm check`（含严格脚本 `typecheck`）、`pnpm cdp:journeys`、`pnpm probe:gates`、`pnpm pack-parity` 与 `pnpm release-smoke` 验证。
