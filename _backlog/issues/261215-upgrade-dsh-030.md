---
status: 待落地
opened: 2026-12-15
---

# 推敲：把 `vendor/dsh` 从 `dsh-v0.2.2-rc.5` 升到 `dsh-v0.3.0-rc.2`

> 立卡：2026-12-15 ｜ 状态：待落地 ｜ 类型：Task ｜ 可关闭：否 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 授权：用户本轮点名（2026-12-15 对话：「先git提交，然后再按照这个issue里的计划…自动推进」）

**问题与期望结果：** DSH 依赖要升到 `0.3.0` 线（`dsh-v0.3.0-rc.2`）。本仓当前钉位 `vendor/dsh = dsh-v0.2.2-rc.5`，分发包 `engines.dsh = ">=0.2.2-rc.5 <0.3.0-0"`、`engines.node = ">=24.9.0"`，在 0.3.0-rc.2 上**装完即被启动预检禁用**。本轮目标：把仓升到 0.3.0-rc.2 并让全量门禁、真浏览器旅程与发布矩阵全绿，同时把 0.3.0 引入的破面按证据逐片修掉。

**当前情况：** 两轮研究已完成，证据在 [`_backlog/research/261215-dsh-030-upgrade-assessment/`](../research/261215-dsh-030-upgrade-assessment/README.md)。第一轮对照上游迁移手册逐章分诊；第二轮用**已安装的 0.3.0-rc.2 全局包 + Cordis 4.2.0 源码**做了独立复现，抓出两条手册盲区级 P0。关键结论见下「已知与未决」。

**未决问题（仅剩 1 个真选）：** 升 pin 后 `engines.dsh` 的**上限**怎么写（`>=0.3.0-rc.2 <0.4.0-0` 还是沿用现行「<下一 minor>-0」口径）与**分发包版本号**（断代必须换版本号，否则已装用户收不到升级提示）——见「方案与取舍 §1」，属用户拍板项。

**下一步：** 本卡 `毕业：做现在`，**不是授权**；待用户点名启动后，按「切片台账」S0→S7 推进，S0 是唯一需要人类显性化要求的一步（动 `vendor/dsh` 钉位）。

---

## 已知与未决

### 已确认事实（经独立复现，非纸面推断）

- **P0-1 `engines.dsh` 上限断代**：0.3.0 的 `app-boot/plugin-compatibility.ts` 有 `engines.dsh` 时**只看它**（忽略 peer）；`satisfies('0.3.0-rc.2', '>=0.2.2-rc.5 <0.3.0-0', {includePrerelease:true}) = false` → 行被 `disabled`，打印 `dsh: disabling profile plugin row`。`engines.node` 的 `>=24.9.0` 也被 0.3.0 的 `^24.22.3 || >=26.13.1` 门槛卡住（本机 `v24.23.0` 合格）。门禁 `checks/gates/vendor-release.ts:190-214` 会拿 `vendor/dsh` 的声明比对本仓下限。
- **P0-2 `/@deepseek-ai/dsh-session` 拆包**：本仓有**值导入**（`src/host/observability.ts:26` 的 `Session` + `appendPluginRecord`；`tests/host/observability.spec.ts:6` 的 `SessionStore` + `pluginRecordOf`）。0.3.0 的 `dsh-session` 根入口只值导出 `SessionId`/`SessionSeq`/`SESSION_FORMAT_VERSION` 等，**不**导出 `Session` 类、`SessionStore`、`appendPluginRecord`、`pluginRecordOf`、`foldSurface`（后者都在 `dsh-session-store`）。其余 13 处只用 `SessionId`/`type Session` → 不动。
- **P0-3 根配置引用已删包**：根 `package.json:152` 的 `@deepseek-ai/dsh-tool-executor-native` devDep、`tests/host/cabinet-composition.spec.ts:59` 与 `companion-and-mcp-containment.spec.ts:41` 的 `HOST_PLANE` 行、`tsconfig.tsx.json` 中 8 条指向已删包的 path alias（`tool-executor-native/ptc`、`tool-office`、`tool-working-directory`、`cua-bundle`、`experimental-cua-macos`、`experimental-ptc-runtime-python`、`personalized-recommendations`、`client-ui-settings-plugins*`）。**不改 → `pnpm install` / `pnpm typecheck` 第一步就挂。**
- **P0-4 客户端 `ctx.root` 在 Cordis 4.2 下抛错（本轮新发现，手册盲区）**：0.3.0 的浏览器前端依赖 `@deepseek-ai/cordis ~4.2.0`（0.2.2 是 4.10），4.2 **移除了** `ctx.root`（只保留 `ctx[Context.root]` 符号）。本仓 `src/client/contract/runtime.ts` 全文件围绕 `ctx.root`（L12/13/17/19/24/25/46/57/58），而 `src/client/index.ts:102-104` 在 `apply` 里连调三次 `registerOptionalBridge(ctx, ...)`，`sessions`/`remote` 服务在真实运行时**已提供** → `ctx.inject` 的 fiber 立刻激活 → `scope.effect(install)` **同步**执行 → `optSvc.get(ctx.root)` **同步抛 `cannot get property "root" without inject`**。现有客户端测试抓不到，是因为别名指向 4.1（`vitest.config.ts` → `vendor/dsh/vendor/cordis/src`）；升级 pin 后测试会立刻红。**修法**：`ctx.root` → `ctx[Context.root]`，`Context` 从 `@deepseek-ai/cordis` 以**值**导入（client bundle 的 `PLATFORM_MODULES` 已含 cordis，无需改 externals）。
- **P1-1 `headless.patch.yml` 漏写 `applyPatch: false`**：0.3.0 的 `tool-fs` 默认语义改为 `applyPatch ?? edit`（`edit` 默认 true），0.3.0 `dsh-base` 的 `tool-fs` 行没有 config → **headless 下会冒出 `apply_patch` 工具**。本仓 `cabinet-core` 已显式写死，但 headless 组合没有。
- **P1-2 3 条死覆盖**：`cabinet-core.patch.yml` 的 `tool-working-directory`、`executive-shell.patch.yml` 的 `ui-settings-plugins` / `ui-settings-plugin-inventory` —— 0.3.0 已无这些行，无害但会误导。
- **P1-3 `headless.patch.yml` 的 `insert agent-preset-registry` 在 0.3.0 变重复 id 行**：0.3.0 `dsh-base` 已有该行且 `disabled: true`、`dsh-headless` 又置 `disabled: false`；`applyEntryPatches` 的 `insert` 是 `data.push`（不去重），结果列表里两行同 id。经 `loader/src/config/group.ts:53` 的 `Object.fromEntries` 验证**行为安全**（后者覆盖前者 → 本仓行胜出，`default: cabinet-general` 生效），但条目重复应清理（改为对既有行做 config override）。
- **不命中面**：`ctx.root` 是 Cordis 4.2 唯一真实破面（`Service.config`/`resolveConfig`/`symbols.metadata`/`ctx.isolate`/`ctx.parallel` 全仓 0 命中）；`tool-executor-*`→`tool-registry-*` 只在测试装置；`working_directory` 工具已删；PTC/Python PTC/exec-host 全不命中；`settings.plugins.tab` 0 命中；React 18→19 本仓 client 构建把 react 设为 external（不打包副本），风险主要在测试环境 `vitest.config.ts:183-185`。

### 历史 ADR 与否决边界核对

- 已查 `docs/README.md` → `docs/contracts/{product,presets,security,data-model}.md` 与 `notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md`：现行合同锁定 `engines.dsh: ">=0.2.2-rc.5 <0.3.0-0"`、`engines.node: ">=24.9.0"`、分发包 `0.3.4`；Note 的 Alternative 明确否决「在 0.2.x 中双版本兼容 0.2.1 与 0.2.2」——**同样的逻辑对本轮成立：直接断代升 0.3.0，不双版本兼容**。
- 已查 `notes/rejected/` 与 `_backlog/triggers.md`：**无**否决本升级的现行边界；`triggers.md` 的 3 条 `pnpm sync-dsh` 触发条件（glob 语义 / 原生占位文案 / 自研域正当性）在升级后应按其条文重新触发复核（不走本卡）。
- **硬边界不变**：绝不碰 `vendor/dsh`（仅 `pnpm sync-dsh -- --confirm-human-sync`）、`engines.dsh` 只用 `engines.dsh` 不写 `workspace:`、纯核 `src/core` 零 `@deepseek-ai/*`、不引入第三方重包。

### 未决问题（等人拍板）

1. `engines.dsh` 上限口径：`>=0.3.0-rc.2 <0.4.0-0`（与现行「<下一 minor>-0」一致）还是其它；
2. 分发包版本号：断代到 `0.3.5` 还是 `0.4.0`（断代必须换号）；
3. `release-verification.json` 是否随 S0 的 `pnpm sync-dsh` 自动补记 `0.3.0-rc.2: verified`（脚本会在 typecheck 通过后才写）。

---

## 方案与取舍

### 1) 断代而非双版本兼容

沿用 Note `2026-12-06-dsh-022-migration-and-boundaries.md` 的裁决：**不**在 `0.2.x` 里双版本兼容 0.3.0；以 `engines.dsh` 上限硬切换，用版本号断代。取舍：失去旧宿主编译保护，但避免两套 `ctx.schedule`/`tools.execute`/session 导入分支与双份金样矩阵。

### 2) 升 pin 唯一合法通道

`pnpm sync-dsh -- --tag dsh-v0.3.0-rc.2 --confirm-human-sync`（Gate 5 硬守；脚本会 fetch → checkout → 写 `vendor/UPSTREAM.md` → 按 `engines.node`/`engines.dsh` 门禁 → install → typecheck → 仅在 typecheck 通过后写 `release-verification.json` 的 `verified`）。**不**用 `git read-tree`（迁移手册 §B 是写给上游产品树仓库的，见研究 §四-盲区 4）。

### 3) 先改「会立刻炸」的面，再逐片收口

详见「切片台账」S0→S7。设计要点：
- S0 单独一片（升 pin 暴露全部编译面），**不与任何源码改动混在同一个提交**；
- 客户端 `ctx.root` 在 S4 单独一片，先加一个能复现 4.2 行为的回归断言（在 typecheck 后先红后绿），再改；
- 死覆盖、`applyPatch: false`、重复 id 在 S5 一片清理；
- React 19 评估单列 S6（不阻塞主线，但若 `vitest` 的 react 解析要与 0.3.0 对齐则必须做）。

### 4) 不做清单

- 不双版本兼容 0.2.2；
- 不改 `vendor/dsh` 任何文件（含 `docs/`、`README*`）；
- 不照抄迁移手册 §B 的 `read-tree`；
- 不对 0.3.0 做「未验证就承诺」（本轮结论都是静态 + 已装全局包的独立复现，升级后以 `vendor/dsh` 源码为准）。

---

## 场景（外部结果三要素）

- **触发**：DSH 依赖升级到 `0.3.0` 线（`dsh-v0.3.0-rc.2`），本仓需从 `dsh-v0.2.2-rc.5` 迁移。
- **用户得到**：分发包在 0.3.0-rc.2 上可装、可启、模型可见面与 UI 不退化；`pnpm check` / `pnpm e2e` 12/12 / `pnpm check:ci` 全绿；旧用户按 `engines.dsh` 的硬切换自然分流（旧宿主拒绝安装，不坏 profile）。
- **完成条件**：验收标准 1–11 全绿；`vendor/dsh` 零手工改动；每片一个提交；收口时文档同步 + `审查：` 已记。

## 验收标准

| # | 行为 | 类别 | 输入/状态 | 通过信号 | 负例/恢复 | 证据 owner | 人判断 |
|---|---|---|---|---|---|---|---|
| 1 | 升 pin 后 `vendor/dsh` 钉 `dsh-v0.3.0-rc.2` | 编排 | `pnpm sync-dsh -- --tag dsh-v0.3.0-rc.2 --confirm-human-sync` | `vendor/UPSTREAM.md` 三行（tag/SHA/日期）与 `git -C vendor/dsh describe` 一致；Gate 5 绿 | 无 `--confirm-human-sync` 时脚本拒绝 | `tools/maintenance/sync-dsh.ts`；`pnpm verify` Gate 5 | 用户点名（唯一） |
| 2 | `engines.dsh` 上限与 0.3.0-rc.2 相容且**不**放行 0.2.x | 编排 | 包 `package.json` | `semver.satisfies('0.3.0-rc.2', engines.dsh, {includePrerelease:true}) === true` 且 `satisfies('0.2.2-rc.5') === false`；Gate 6a 绿 | 旧 range 会让 0.3.0 预检禁用该行 | `checks/gates/vendor-release.ts:190-214`；`tests/checks/v2-gates.test.ts` | 人选口径 |
| 3 | `engines.node` ≥ `^24.22.3 \|\| >=26.13.1` 的 vendor 门槛 | 编排 | 根与包 `package.json` | Gate 6a 的 Node floor 比对绿；`pnpm install` 通过 preinstall | `>=24.9.0` 会让门禁红 | `vendor-release.ts:202-214`、`tools/release/export-dist.ts:231-236` | — |
| 4 | 根 devDeps / tsconfig alias / `HOST_PLANE` 不再引用已删包 | 编排 | 根 `package.json`、`tsconfig.tsx.json`、`tests/host/*` | `pnpm install` 不报 workspace 解析失败；`pnpm typecheck` 过；`cabinet-composition.spec.ts` 与 `companion-and-mcp-containment.spec.ts` 的 plane 行全部是本仓可解析的包 | 8 条 alias 仍指已删路径 → typecheck 红 | `tests/host/cabinet-composition.spec.ts`、`tsconfig.tsx.json` | — |
| 5 | `observability` 的 session 值导入迁到 `dsh-session-store` | 确定性 | `src/host/observability.ts` + `tests/host/observability.spec.ts` | `pnpm typecheck` 绿；`observability.spec.ts` 全绿（含 `appendPluginRecord` 6 类记录 `deriveMessages()` 零污染、`pluginRecordOf` 等） | 保留 `dsh-session` 值导入 → 运行期 `does not provide an export named` | `tests/host/observability.spec.ts` | — |
| 6 | 客户端不再读 `ctx.root`，改读 `ctx[Context.root]` | 确定性 | `src/client/contract/runtime.ts`、`src/client/contract/contracts.ts` | 在 Cordis 4.2 语义下挂载 built client 插件不抛 `cannot get property "root" without inject`；`tests/client/*` 全绿（升级后 alias 指向 4.2 时会自然复现） | 保留 `ctx.root` → 升级后 client 挂载即炸 | `tests/client/slot-runtime-integration.spec.ts`、`tests/client/action-board-and-native-ux.spec.ts` | — |
| 7 | headless 组合不再隐式获得 `apply_patch` | 编排 | `packages/dsh-smart-assistant/headless.patch.yml` + 组合 dump | 0.3.0 组合下 headless 的 `tool-fs` 解析结果 `applyPatch === false`（显式 config）；`cabinet-composition.spec.ts` 的 BUG-172 套件绿 | 缺 `applyPatch: false` → headless 长出 `apply_patch` 工具 | `tests/host/cabinet-composition.spec.ts`、`--dump-config` | — |
| 8 | 3 条死覆盖清理，`agent-preset-registry` 行改为 override | 编排 | `patches/cabinet-core.patch.yml`、`patches/executive-shell.patch.yml`、`headless.patch.yml` | 组合结果无指向不存在 id 的 patch；`agent-preset-registry` 只有一行（或 insert 行去掉）；`--dump-config` 无 `disabled` 残留 | 死覆盖仍在 → 误导 + 下次升级难查 | `tests/host/cabinet-composition.spec.ts`、Gate 8 composition hygiene | — |
| 9 | React 19 对齐评估落地（或显式不做） | 编排 | `package.json` devDeps / `vitest.config.ts` / `@types/react` | 要么对齐 `^19.3.1` 并 `tests/client` 全绿，要么在卡上记录「0.3.0 下测试环境仍跑 18.3 不影响生产」的判定与证据 | 对齐后 `tests/client` 报 React 19 API 错误 → 暴露需修的 API 面 | `vitest.config.ts`、`tests/client/*` | 是否对齐 |
| 10 | `ui-primitives` 根导入是否切 `/client` 已核对 | 编排 | `src/client/contract/primitives.tsx` | 0.3.0 兼容承诺仍在（研究 §二 03.3），不改也能跑；若切 `/client` 则 `tests/client` 仍绿 | 切错 → bundler externals 报错 | `tsdown.config.ts`、`tests/client/*` | — |
| 11 | 全量地板与文档收口 | 编排 | 全仓 | `pnpm check` 全绿（含 16 门禁）、`pnpm e2e` 12/12、`pnpm check:ci` 的 release 矩阵绿；`docs/contracts/product.md`、`packages/dsh-smart-assistant/README.md`、`tools/release/export-dist.ts` 的安装手册与 `release-verification.json` 同步；`vendor/dsh` 零手工改动 | 任一红 → 不翻 `已结` | `pnpm check` / `pnpm e2e` / `pnpm check:ci` | 用户验收 |

> 每条验收的触发与互补状态都在表中：1–4、7–8 是「不改就红」的编排面；5–6 是「不改就运行期炸」的确定性面；9–10 是需拍板的评估面；11 是地板。

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S0 升 pin（需用户显性化要求）+ 全量 typecheck 暴露编译面 | 待推进 | — |
| S1 `engines.node` / `engines.dsh` / 包版本断代 + 同步门禁/测试/文档旧 range | 待推进 | — |
| S2 根 devDeps + `tsconfig.tsx.json` 8 条死 alias + 两处 `HOST_PLANE` | 待推进 | — |
| S3 session 拆包值导入（`observability.ts` + `observability.spec.ts`） | 待推进 | — |
| S4 **客户端 `ctx.root` → `ctx[Context.root]`** + `ClientContext.root` | 待推进 | — |
| S5 3 条死覆盖 + `headless.patch.yml` 的 `applyPatch: false` + `agent-preset-registry` 改 override | 待推进 | — |
| S6 React 19 评估 + `vitest.config.ts` react 解析 + `ui-primitives` 根导入核对 | 待推进 | — |
| S7 收口：文档/安装手册/`release-verification.json` 同步 + 全地板 | 待推进 | — |

## 关闭条件

验收标准 1–11 全绿，S0–S7 台账每片有真跑命令与证据，`审查：agent` 已记，卡翻 `已结` 并 `git mv` 进 `_archive/settled_issues/`；`vendor/dsh` 零手工改动。

## 去向

`implemented`（升级后的架构边界与断代决策应更新/新增 Agent Note，并回挂 `docs/contracts/product.md` 的 vendor override 台账）。
