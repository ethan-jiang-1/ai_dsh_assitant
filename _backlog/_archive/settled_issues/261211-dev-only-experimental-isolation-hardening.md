---
status: 已结
opened: 2026-12-11
---

# 收口：开发态实验插件隔离加固与发布零依赖闭环

> 立卡：2026-12-11 ｜ 结案：2026-12-11 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 机械门禁全绿（`pnpm check` 647/647 + 17 gates + `pnpm probe:gates` 23/23）+ 真机互补态 A/B/C 实测通过 + 语义自审确认零副作用 ｜ 可关闭：是
> 授权来源：本轮用户显性点名立卡并静默落地三切片（研究底座见 [`261211-dev-only-experimental-plugins.md`](../research/261211-dev-only-experimental-plugins/261211-dev-only-experimental-plugins.md)）。

## 外部结果三要素

- **触发**：审计 [`_backlog/research/261211-dev-only-experimental-plugins/`](../research/261211-dev-only-experimental-plugins/README.md) 的技术支撑面时，发现「开发态借用 DSH 开发者工具（`--debug`）、发布态零依赖」仍存在 4 条未封死的门禁盲区、1 个 dev 实例账本串用实锤 Bug 与多处排障文档漂移。
- **用户得到**：
  1. 发行包 `packages/dsh-smart-assistant/` 对 `vendor/dsh/packages/experimental/` 全量实验包实现**四口机械封堵**（`cordis.patch.yml`、`headless.patch.yml`、`package.json` 含 `peerDependencies`、`src/**` 代码导入），动态读取上游目录作为唯一事实源，零影子黑名单；
  2. 普通 `pnpm start` 不再静默复用此前 `pnpm start -- --debug`（或自定义 `--patch`）启出的带实验插件与明文抓包的实例，同时保留普通 `pnpm start` 之间的热复用快路径；
  3. 排障手册、dev-loop 索引、`debug.overlay.yml` 文件头与 2026-11-29 Agent Note 口径全部对齐现行事实。
- **完成条件**：所有验收标准与负例/互补态验证全绿，零副作用（既有测试、`pnpm check`、`pnpm probe:gates` 及真实 `pnpm start` 快路径全部通过）。

## 已知与未决

- **历史 ADR 与否决边界核对**：
  - 已查现行决定 [`notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md`](../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md)：确立了检查器只进 `debug.overlay.yml`、不进核心 `cordis.patch.yml` 的方向（本次就地更新其 L20/L30 矛盾与遗漏的 `client-ui-stats`，不重复建 note，故 `去向：none`）；
  - 已查否决决定 [`notes/rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md`](../../../notes/rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md)：Computer Use 不进 dev overlay 也不进发行包，本次继续严格遵守；
  - 已查 [`_backlog/triggers.md`](../../triggers.md)：无关联未触发重开项。
- **无未决分歧**：全部方案属于纯工程加固与文档纠偏，不碰 `vendor/dsh/`，不改变发行包运行态行为。

## 方案与取舍

1. **切片 S1（研究定稿补完）**：把 `dsh-app-boot` BFS 依赖解析、动态实验包唯一事实源、4 条泄漏口、`--debug` 账本串用与 `captureFetch` 明文抓包事实补全进 [`261211-dev-only-experimental-plugins.md`](../research/261211-dev-only-experimental-plugins/261211-dev-only-experimental-plugins.md)。
2. **切片 S2（动态实验包封堵门禁）**：
   - 在 `checks/gates/shared.ts` 增加 `collectVendorExperimentalPackages(experimentalRoot)`，直接从 `vendor/dsh/packages/experimental/*/package.json` 收集全量实验包名（涵盖不带 `dsh-experimental-` 前缀的 `dsh-cua`、`dsh-tool-ralph`、`dsh-tool-session-query` 等），在 `checks/verify/run.ts` 用 `nonEmptyCorpusProblems` 防空集假绿；
   - **Gate 8 (`checks/gates/composition.ts`)**：`compositionHygieneProblems` 接受可选 `experimentalPackages?: readonly string[]`，对 `cordis.patch.yml` 与 `headless.patch.yml` 均按解析后的 `collectCordisRows(...)`（补充覆盖 `group: true` 数组配置）校验 `name` 字段，既杜绝注释误伤又封堵两份发行 patch；保留原有 `FORBIDDEN_CORE_PACKAGES` 以兼容非实验闭包黑名单与既有单测；
   - **Gate 6a (`checks/gates/vendor-release.ts`)**：`dependencyPoseProblems` 接受可选 `experimentalPackages?: readonly string[]`，禁止 `packages/dsh-smart-assistant/package.json` 的 `dependencies`、`optionalDependencies`、`peerDependencies` 出现任何实验包；
   - **Gate 12 (`checks/gates/self-containment.ts`)**：`selfContainmentProblems` 接受可选 `experimentalPackages?: readonly string[]`，基于现有 TS AST 遍历检查 `ImportDeclaration` / `ExportDeclaration` / `import()` / `require()` 模块说明符（含子路径 `${pkg}/...`），阻断 `packages/dsh-smart-assistant/src/**` 导入任何实验包（`tools/`、`probes/`、`tests/` 不受影响）；
   - **防副作用设计**：新增参数全部可选，保持既有单测调用零破坏；不改动 `packages/dsh-smart-assistant/src/**` 运行时代码。
3. **切片 S3（修复 `--debug` 账本串用 Bug）**：
   - `tools/dev/instance.ts`：`InstanceLedgerEntry` 新增可选 `dshArgs?: readonly string[]` 与 `debug?: boolean`；`record` 接受 `-- <args...>` 写入账本；`instanceReusable` 新增可选 `expectedArgs?: readonly string[]`（默认 `[]`），当记录的 `dshArgs`（缺省按 `[]` 向后兼容旧账本/旧夹具）与 `expectedArgs` 不一致时拒绝复用并给出明确原因；同时对 `entry.dshArgs` 中出现的 `--patch <file>` 校验 mtime；
   - `tools/dev/start.sh`：向 `instance --record` 透传 `${dsh_args[@]}`，保持 `--debug` / `--patch` 启动跳过复用且普通 `pnpm start` 不再复用 `--debug` 实例。
4. **切片 S4（文档与 Note 对齐）**：
   - 修正 `docs/guides/run-ops.md` §二（改为 `pnpm start -- --debug`、补齐 `client-ui-stats`、移除或标注已禁用的 `Plugin Inventory` 与 `/export`）、`docs/guides/dev-loop.md` §三（一行指向 `debug.overlay.yml` 与 `run-ops.md` §二）、`tools/dev/overlays/debug.overlay.yml` 文件头注释、以及 `notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md` L20/L30。

## 验收标准

- [x] **负例红→绿（Gate 6a / 8 / 12）**：`tests/checks/v2-gates.test.ts` 新增 4 条单测验证 `collectVendorExperimentalPackages`（含非前缀 `dsh-cua`/`dsh-tool-ralph` 与检查器三件套）、`cordis.patch.yml`（含 `group: true` 嵌套）与 `headless.patch.yml` 阻断且注释零误报、`package.json` `peerDependencies` 阻断、`src/` 静态/子路径/动态 `import()`/`require()` 阻断且散文零误报。
- [x] **互补态测试（dev 实例账本）**：`tests/host/dev-instance-registry.spec.ts` 与 `tests/checks/dev-instance-cli.test.ts` 覆盖「`--debug`/`--patch` 写入的账本被普通 `--check` 拒绝」与「同参/旧账本向后兼容」。
- [x] **真机互补态端到端验证**：Node 24.23.0 实测 ① `pnpm start -- --debug`（preflight 绿，账本 `debug: true` + `dshArgs: ["--patch", ".../debug.overlay.yml"]`，`dev:probe` 返回 `mounted: true, active: 157, inactive: 0`）→ ② 紧接普通 `pnpm start`（拒绝复用，收掉 pid 85343 并新起干净实例，账本 `debug: false, dshArgs: []`，`dev:probe` 返回 `mounted: false, active: 153, inactive: 0`）→ ③ 二次普通 `pnpm start`（命中热复用 `复用已有实例`，快路径无退化），测后已清理进程。
- [x] **全量防回归与负控地板**：`pnpm check`（`typecheck` + `oxlint` 0 告警 + `jscpd` 0 克隆 + `test` 647/647 across 76 files + `verify` 17/17）全绿，`pnpm probe:gates` 23/23 全绿，`git -C vendor/dsh status --porcelain` 为空。

## 切片台账

| 片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | 补全研究定稿技术支撑与漏项 | 已完成 | [`261211-dev-only-experimental-plugins.md`](../research/261211-dev-only-experimental-plugins/261211-dev-only-experimental-plugins.md) 与题名页已整合为唯一单页正文并过 Gate 13/15 |
| S2 | 动态收集上游实验包并加固 Gate 6a / 8 / 12 + 单测 | 已完成 | `checks/gates/{shared,composition,vendor-release,self-containment}.ts` + `checks/verify/run.ts` + `tests/checks/v2-gates.test.ts` 新增 4 条负例/正例单测全绿 |
| S3 | 修复 `start.sh` + `instance.ts` `--debug` 账本串用 + 单测 | 已完成 | `tools/dev/{instance.ts,start.sh}` + `tests/host/dev-instance-registry.spec.ts` + `tests/checks/dev-instance-cli.test.ts` 全绿 |
| S4 | 对齐 `run-ops.md`、`dev-loop.md`、`debug.overlay.yml` 与 2026-11-29 note | 已完成 | 4 文件全部对齐现行 `--debug` 与四口门禁事实，Gate 13/14/16 全绿 |
| S5 | 全量 `pnpm check` + `pnpm probe:gates` + 真机互补态实测 | 已完成 | Node 24.23.0：`pnpm check` 647/647 + 17 gates、`pnpm probe:gates` 23/23、A/B/C 真机三段互补验证全绿、`vendor/dsh` 洁净 |
