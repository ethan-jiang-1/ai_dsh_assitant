---
topic: DSH 0.2.2 → 0.3.0 升级：本仓适配面逐项核查、与迁移手册的对照与盲区取证
intent: 对照上游 _misc/plugin-migration-0.2.2-to-0.3.0 九篇手册 + 上游 dsh-v0.3.0-rc.2 源码与已安装全局包，核查本仓从 dsh-v0.2.2-rc.5 升级需要适配哪些面，并找出手册未覆盖的盲区
---

# DSH `0.2.2` → `0.3.0` 升级适配面核查（本仓 `ai_dsh_assitant`）

> **取证基线（2026-12-15）**：
> - 本仓当前钉位：`vendor/dsh` = `dsh-v0.2.2-rc.5`（`9c2670d3bce5275e0d1610272958121af87787bb`），根与分发包均声明 `engines.dsh: ">=0.2.2-rc.5 <0.3.0-0"`、`engines.node: ">=24.9.0"`。
> - 目标版本：`dsh-v0.3.0-rc.2`（`3c8592f5417a5cb74e52832ac656260f3a3b58ee`）。**无 final 0.3.0 tag**，口径同迁移手册按最后一个 RC（rc.2）对齐。
> - 一手取证源：① 上游迁移手册 9 篇（`/Users/bowhead/deepseek-harness/_misc/plugin-migration-0.2.2-to-0.3.0/00-index.md` … `08-upgrade-plan.md`）；② 本机已安装的**真实 0.3.0-rc.2 全局包**（`~/.nvm/versions/node/v24.23.0/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/*`，含 `dsh-base` / `dsh-web-app` / `dsh-headless` 三份 `cordis.patch.yml`）；③ 上游 `dsh-v0.3.0-rc.2` tag 源码（GitHub raw，逐文件比对）。
> - 本材料是**研究原料**（不是结论），状态由题名页 `_backlog/_archive/research/261215-dsh-030-upgrade-assessment/README.md` 持有；本页不写 status。

---

## 零、一句话结论（给决策用）

| 问题 | 结论 |
|---|---|
| **要不要适配？** | **要，而且不是改几个包名那么简单。** 本仓在 `dsh-v0.3.0-rc.2` 上**当前装不上、启不起来**：`engines.dsh` 上限 `<0.3.0-0` 会让 0.3.0 的启动预检直接禁用整个 bundle（`dsh-smart-assistant` 行不加载）。这是 P0，必须显式升版断代。 |
| **代码面要改多少？** | 迁移手册列出的 8 个 P0 板块里，本仓**真正命中的只有 2 个**（`engines.dsh` 门槛、`tool-fs.applyPatch` 默认值语义），其余大多数是「扫描命中为 0 / 已被 `src/core` 零依赖设计隔开」。这与 `0.2.1→0.2.2` 那次（改 28–32 文件）相比**轻得多**。 |
| **真正的风险在哪？** | 不在「照着手册改菜单」，而在**书上写反的两条静默风险**（见 §三）：① `@deepseek-ai/dsh-session` 拆包在本仓有**真实生产导入**（`observability.ts` 的 `Session` + `appendPluginRecord`），手册只说了一句「从 `dsh-session-store` 导入」，但**没给本仓这类「值导入」的完整迁移表**；② `tool-fs.applyPatch` 新默认值「跟随 edit」会让**未显式写 `applyPatch: false` 的组合**悄悄长出 `apply_patch` 工具，本仓已显式写死，但**测试装置 / eval 底座 / 用户 profile 没有**。 |
| **手册有没有盲区？** | **有，至少 5 条**（§四），其中 2 条足以让升级按手册做完仍然红或静默坏。 |

---

## 一、本仓现状速览（升级前盘点）

| 维度 | 现状 | 出处 |
|---|---|---|
| `vendor/dsh` 钉位 | `dsh-v0.2.2-rc.5` | `vendor/UPSTREAM.md` |
| 分发包 `engines.dsh` | `>=0.2.2-rc.5 <0.3.0-0` | `packages/dsh-smart-assistant/package.json:18` |
| 根 `engines.node` / 包 `engines.node` | `>=24.9.0` / `>=24.9.0` | 根 `package.json`、包 `package.json` |
| 本机 Node | `v24.23.0`（满足 `^24.22.3 \|\| >=26.13.1`） | `node --version` |
| 本机全局 `dsh` | **已是 `0.3.0-rc.2`**，`engines.node: ^24.22.3 \|\| >=26.13.1` | `~/.nvm/.../@deepseek-ai/dsh/package.json` |
| 本仓宿主入口依赖的 DSH 服务 | `tools` / `agents` / `systemPrompt`（`cabinet-host`）；`sessionController` / `workspaceRegistry` / `schedule` / `commands`（`cabinet-roster`） | `src/index.ts:73`、`src/roster.ts:17-25` |
| 分发包 `@deepseek-ai/*` peer | 18 个包（`cordis` / `dsh-agent` / `dsh-agent-preset` / `dsh-api-session-controller` / `dsh-client-connection` / `dsh-commands` / `dsh-home-paths` / `dsh-llm` / `dsh-schedule` / `dsh-session` / `dsh-session-query` / `dsh-skill-filesystem` / `dsh-subagent` / `dsh-system-prompt` / `dsh-tools` / `dsh-user-approval` / `dsh-workspace` / `schemastery`） | 包 `package.json` |
| `src/core/` | 零 `@deepseek-ai/*` 导入（设计约束），升级基本不受影响 | 全仓扫描 |
| 系统提示 / 工具面 | `system-prompt/assemble`、`tools.restrict`、`tools/change`、`tools/pre-execute`、`ctx.tools.guard` | 多处 |
| 前端 | 浏览器 client 入口，用 `@deepseek-ai/dsh-client-ui-primitives`（以命名空间 `*` 导入） | `src/client/contract/primitives.tsx:2` |

---

## 二、与迁移手册逐章对照：本仓命中矩阵

> 判定口径：**命中** = 本仓源码/配置/测试里存在该章描述的「旧写法」；**不命中** = 全仓扫描（排除 `vendor/`、`runtime/`、`_backlog/_archive/`、`lib/`）为 0；**部分** = 只有测试装置或文档命中。

### 00 · 全仓自检扫描命令（手册 §二）的实跑结果

| 手册扫描块 | 本仓结果 |
|---|---|
| ① 已删/改名/退役包 | **命中**：根 `package.json:152` 的 `@deepseek-ai/dsh-tool-executor-native`、`tsconfig.tsx.json` 里 8 条指向已删包（`tool-executor-native/ptc`、`tool-office`、`tool-working-directory`、`cua-bundle`、`experimental-cua-macos`、`experimental-ptc-runtime-python`、`personalized-recommendations`、`client-ui-settings-plugins*`）的路径别名；测试 `HOST_PLANE` 两处 `tool-executor-native` 行。**分发包 peer 里没有这些包。** |
| ② Session 拆包 / Cordis | **命中**：`packages/dsh-smart-assistant/src/host/observability.ts:26` 从 `@deepseek-ai/dsh-session` **值导入** `Session` + `appendPluginRecord`；`tests/host/observability.spec.ts:6` 值导入 `SessionStore`、`pluginRecordOf`。`ctx.root` / `Context.root` / `foldSurface` / `Session.fromData` 全仓 0 命中。 |
| ③ 工具 / PTC / 执行宿主 | **部分命中**：`tests/host/cabinet-composition.spec.ts`、`companion-and-mcp-containment.spec.ts` 的 `HOST_PLANE` 含 `tool-executor-native`；`workspace-root` / `remote-ssh` / `exec-host` 0 命中；`bootstrapPath` 0 命中（不用 PTC）。 |
| ④ Client UI / React 19 / 槽 | **部分命中**：`client/contract/primitives.tsx` 从 `@deepseek-ai/dsh-client-ui-primitives` 以 `*` 导入（手册 §03.3 说兼容承诺仍在，但**建议**切 `/client`）；`settings.plugins.tab` 0 命中；`ReactDOM.render` / `findDOMNode` / `defaultProps` 0 命中；`useTheme` 0 命中（**本仓没用手工拼装的 Slot props 测试**，见 §五）。 |
| ⑤ 领域包 | **不命中**（`cua-bundle` / `office_` / `deepseek-auth` / `allow-version` 0 命中；`engines.dsh` 命中见 ⑥）。 |
| ⑥ 插件声明的兼容范围 | **命中**：`engines.dsh: ">=0.2.2-rc.5 <0.3.0-0"`（根与包），外加十余处测试/文档/门禁断言它（见 §三-A）。 |

### 01 · 运行基座、Cordis、Session 与组合清单

| 手册项 | 本仓判定 | 依据 |
|---|---|---|
| §1 Node `^24.22.3 \|\| >=26.13.1` | **命中（P0）**：根与包 `engines.node` 仍是 `>=24.9.0`；`checks/gates/vendor-release.ts` 的 Node 下限门禁会拿 `vendor/dsh` 的 `engines.node` 比对本仓，升级后会自动变红。**本机 `v24.23.0` 合格。** | `package.json`、`packages/dsh-smart-assistant/package.json:17`、`checks/gates/vendor-release.ts:202-214`、`tools/release/export-dist.ts:231-236` |
| §2 `@deepseek-ai/dsh-session` 拆包 | **命中（P0）**，见 §三-B | `src/host/observability.ts:26` |
| §3 Cordis `4.0.0-rc.12`（`ctx.root`） | **不命中**：0 处 `ctx.root` / `Context.root`；本仓通过 Cordis `Context` 的公开 API 工作（`ctx.on` / `ctx.inject` / `ctx.effect` / `ctx.get`）。 | 全仓扫描 |
| §4 插件兼容性预检（`engines.dsh`） | **命中（P0）**，见 §三-A | 包 `package.json:18` |
| §5 组合清单包解析（bundle-row-package-selection） | **不命中**：本仓不在 profile 里装同名包替换 bundle 行；它自己就是一个 bundle（`dsh.bundle.patch` 两条 patch）。 | 包 `package.json` |
| §6 组合与 bundle 清单（`cua-bundle` 等） | **不命中**：本仓 patches 没有 `cua-bundle` / `personalized-recommendations` / `deepseek-chat-import` 行。 | 扫 patches |
| §7 持久化 / Session 格式 | **不命中**：`SESSION_FORMAT_VERSION` 仍 4，本仓只读诊断迹线走 `appendPluginRecord` 且 `ignorable: true`，不写新事件类型。**但必须注意：本仓若在 0.3.0 上跑「新旧进程混用同一 sessions 目录」会踩单向兼容。** | `docs/contracts/security.md:37`、`notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md:16` |
| §8 会话投影 / `ctx.sessionData` | **不命中**：本仓不用 `evaluateState` / 投影缓存读立面。 | 全仓扫描 |
| §9 其它基座（`working_directory` 工具删除、`profile-context` overlay） | **部分命中**：`working-directory` 行名在 0.3.0 base 仍是 `working-directory`（**未改名**）——但 0.2.2 的 `tool-working-directory` 行**已删除**（见 §四-A）。本仓 `cabinet-core.patch.yml` 仍写着 `- id: tool-working-directory disabled: true`（一条指向已不存在行的**无操作**覆盖）。 | 见 §三-C |

### 02 · 工具、PTC、LLM 与执行宿主

| 手册项 | 本仓判定 | 依据 |
|---|---|---|
| §1 `tool-executor-*` → `tool-registry-*` | **部分命中（P0 仅测试装置）**：本仓生产代码不挂 `tool-executor-*`；**根 `package.json` devDependency 与根测试 `HOST_PLANE` 写死 `@deepseek-ai/dsh-tool-executor-native`**，升级后该包不存在 → 装不上/测试起不来。 | 根 `package.json:152`、`tests/host/cabinet-composition.spec.ts:59`、`companion-and-mcp-containment.spec.ts:41`、`tests/host/helpers/real-cabinet-harness.ts`（`mountAgentLoopTestDependencies` 在 0.3.0 自动挂 `NativeToolRegistry`，无需显式行） |
| §2 `tool-fs.applyPatch` 默认跟随 `edit` | **不命中但必须复核**：本仓 `cabinet-core.patch.yml` 显式写 `applyPatch: false`；**但** 由 `patch` 整体替换整行 config 的语义，这一行是「配置合并」还是「整行覆盖」要死守（见 §四-B）。测试装置 `real-cabinet-harness.ts:517`、`harness-adapter.ts:666` 也显式 `{ applyPatch: false }`。**eval 底座的 `ToolFs` 也显式写了**。 | `patches/cabinet-core.patch.yml:316-320` |
| §3 `office_*` → `document_*` | **不命中**（全仓无 office 工具名引用）。 | 全仓扫描 |
| §4 `working_directory` 工具删除 | **部分命中**：本仓 `cabinet-core.patch.yml` 有一条 `- id: tool-working-directory disabled: true` 的**死覆盖**（该行 0.3.0 已无）；需要删掉或保留为无害空操作（参见 §四-A 的判断）。 | 见 §三-C |
| §5 PTC 协议 6 / Python PTC 删除 | **不命中**（不用 PTC，无 `bootstrapPath`）。 | 全仓扫描 |
| §6 LLM 错误码 / 模型目录 | **不命中**（本仓不硬编码 model id；`dsh-llm` 导出未变）。 | 全仓扫描 |
| §7 `ToolExecutionInput.parent` 变对象 | **需复核**：本仓有 `ToolExecution` 类型的 `tools/pre-execute` 钩子（`ifc-hooks.ts:23` 导入 `ToolExecution`），若它读 `.parent` 的旧形状需改。**扫描未发现读 `.parent` 的实现，待升级后 typecheck 兜底。** | `src/host/ifc-hooks.ts:23` |
| §8 exec-host 改名 | **不命中**（`workspace-root` / `remote-ssh` / `exec-host` 0 命中）。 | 全仓扫描 |
| §9 默认值小项 | **命中 1 项**：`list_agents` 返回 `{ capacity, agents }` 而非裸数组——本仓 `tests/host/*` 与 `probes` 里对 `list_agents` 返回形状的断言需复核；`bash`/`pwsh` 的 `ToolArgsError` 变化本仓不直接调用。 | 待 typecheck / 测试兜底 |

### 03 · Client UI、槽与设置页

| 手册项 | 本仓判定 | 依据 |
|---|---|---|
| §1 React 19 | **部分命中**：包 `package.json` 的 `react` / `react-dom` 还是 `^18.3.1` / `18.3.1`，`@types/react` `~18.3.1`。**本仓 client 构建把 react 设为 external**（`tsdown.config.ts:23-26`），不打包 React 副本，所以「React 18 副本不渲染」风险低；但 **测试环境 `vitest.config.ts` 用根 `node_modules/react`（18.3）**，在 React 19 客户端契约下可能漏检/误报。**需要把 react 19 升级评估纳入。** | `packages/dsh-smart-assistant/package.json`、`tsdown.config.ts`、`vitest.config.ts:183-185` |
| §2 `useTheme` 标准 prop | **不命中（无需改）**：本仓没有手工构造完整 `GlobalStandardProps` 的测试，也没有私有 `hooks.theme`。**但** 如果后续做 Slot 组件测试，需补 `useTheme` / `responsiveHooks` / `themeHooks`。 | 全仓扫描 |
| §3 `ui-slots` / `ui-primitives` / `ui-dockkit` 动态包 | **部分命中**：本仓从包根导入 `@deepseek-ai/dsh-client-ui-primitives`（`*`）。手册说兼容承诺仍在，但建议切 `/client`。**自定义 Web 组合不需要本仓补三行**（本仓不自己拼 Web 组合，走官方 `dsh-web-app`）。 | `src/client/contract/primitives.tsx:2` |
| §4 设置页槽重组 | **不命中**（无 `settings.plugins.tab`、无 General Settings 内置行替换）。 | 全仓扫描 |
| §5 DOM 结构变化 | **部分命中**：本仓大量自建 class 与 `data-testid`，但用的是自己的 `data-dsha-*` 属性，不依赖上游 DOM 直子选择器。**需要复核 `probes/` 里对原生 DOM 的选择器。** | 全仓扫描 |
| §6 会话视图 / Chat / 焦点 | **不命中**（不用 conversation view 焦点、不用 chat node `usePresentation`）。 | 全仓扫描 |
| §7 输入与交互小项 | **不命中**（无 `dsh-directory-picker-*`、无 `desktopFiles`、无 `dsh-client-hmr` 事件端点依赖）。 | 全仓扫描 |
| §8 主题与样式 | **需要复核**：本仓 `src/client/contract/theme.ts` 自己安装主题变量（`installThemeVars`），需要看它是否读私有 `hooks.theme` 或依赖旧主题入口。 | `src/client/contract/theme.ts` |

### 04 · 领域包

| 手册项 | 本仓判定 |
|---|---|
| `cua-bundle` 退役 / CUA 迁移 | 不命中 |
| `deepseek-auth` 成为 DeepSeek 路由必装 | 不命中（本仓不直接装配 DeepSeek 路由，走原生 `dsh-llm-deepseek-*`） |
| `deepseek-chat-import` 内置行 | 不命中 |
| `exec-host-*` 改名 | 不命中 |
| Forge 类型穷尽项 | 不命中 |

### 05 · SDK / Headless / ACP

| 手册项 | 本仓判定 |
|---|---|
| `cordis_inspect` 三合一 | 不命中 |
| `headless` 需 agent preset registry 才能按 ID 恢复 | **部分命中**：本仓 `headless.patch.yml` 已显式 insert `agent-preset-registry` 行（`config.default: cabinet-general`），且 `tests/host/cabinet-composition.spec.ts` 有 BUG-172 用例守着。**需复核 0.3.0 的 headless bundle 现在自己就有 `agent-preset-registry disabled: false` 行（见 §四-C），本仓的 insert 可能与它冲突或冗余。** |
| session 构建走 `ctx.sessionData` | **需复核**：本仓 `src/host/*` 里 `agents.create` 的调用测试侧多，生产侧 `src/` 未直接 `agents.create`（全仓扫描 `src/` 0 命中 `agents.create`，仅 `tests` 与 `checks/eval`）。 |

### 06 · 终端用户 / 07 · 本机已装插件 / 08 · 执行计划

- **06**：用户视角，不影响本仓适配。
- **07**：本机 `~/.dsh/profiles/web` 的第三方插件清单，与本仓库产品树**不是一回事**（手册 §07 末尾自己也这么写）。本仓升级**不触碰** `~/.dsh/profiles/`。
- **08**：执行顺序对 `A. 本机全局 DSH` 与 `B. 本仓库产品树` 做了区分；本仓属于 B，但手册 §B 描述的是它自己那个「`ethan` 分支 + 四套语料」仓库，**不是本仓**——照抄会错（见 §四-D）。

---

## 三、本仓真正要改的 P0 / P1 清单（证据级）

### A. P0 · `engines.dsh` 上限断代（**装完即被预检禁用**）

**事实**（上游 `plugin-compatibility.ts`，0.3.0-rc.2）：

```ts
// 有 engines.dsh 时只看它，peerDependencies 被忽略
if (Object.hasOwn(engines, 'dsh')) {
  return satisfies(runtimeVersion, range) ? {} : { 'engines.dsh': range }
}
// satisfies 用 semver.satisfies(runtimeVersion, range, { includePrerelease: true })
```

本仓 `engines.dsh` = `>=0.2.2-rc.5 <0.3.0-0`，`satisfies('0.3.0-rc.2', '>=0.2.2-rc.5 <0.3.0-0', {includePrerelease:true})` = **false** → 该行被 `disabled` 并打印 `dsh: disabling profile plugin row <id>: >=0.2.2-rc.5 <0.3.0-0`。

**影响范围（不止一行）**：

| 位置 | 现内容 | 处置 |
|---|---|---|
| `packages/dsh-smart-assistant/package.json:18` | `"dsh": ">=0.2.2-rc.5 <0.3.0-0"` | 升版本断代（如 `>=0.3.0-rc.2 <0.4.0-0`），同时**升 `version`**（断代必须换版本号，否则已装用户不会被提示升级） |
| 根 `package.json` | 无 `engines.dsh`（只有 node） | 评估是否同步（根是 private dev root，门禁 `vendor-release.ts` 只查包） |
| `tests/checks/bootstrap-and-release.test.ts:74-92` | 写死旧 range 做夹具 | 同步 |
| `tests/checks/v2-gates.test.ts:606-625, 2600` | 写死旧 range | 同步 |
| `checks/gates/vendor-release.ts:190-197` | 断言 `engines.dsh` 满足钉住的 `vendor/dsh` 版本 | 升级 pin 后自动变红 → 必须同步 |
| `packages/dsh-smart-assistant/release-verification.json` | 只列到 `0.2.2-rc.5` | 由 `pnpm sync-dsh` 自动补（须 typecheck 通过才写） |
| `docs/contracts/product.md:12`、`README.md:14,58`、`export-dist.ts:286,348` 安装手册 | 写死旧 range 文案 | 文档同步 |

**另有一层**：`engines.node` 必须同步抬到 `^24.22.3 || >=26.13.1`（`checks/gates/vendor-release.ts:202-214` 拿 `vendor/dsh` 的 `engines.node` 比对本仓下限，0.3.0 的 vendor 声明是 `^24.22.3 || >=26.13.1`，本仓 `>=24.9.0` 的 `minVersion` 24.9.0 低于 24.22.3 → **门禁直接红**）。本机 Node `v24.23.0` 满足。

### B. P0 · `@deepseek-ai/dsh-session` 拆包（**值导入会运行期报 `does not provide an export named`**）

**事实**（0.3.0-rc.2）：

- `@deepseek-ai/dsh-session` 根入口**只导出类型** + 值导出 `SessionId` / `SessionSeq` / `SESSION_FORMAT_VERSION` / `buildForkSeed` / 若干 surface 判据 / 验证函数；**`Session` 和 `SessionStore` 是 interface**，`appendPluginRecord` / `pluginRecordOf` / `foldSurface` 在 **`@deepseek-ai/dsh-session-store`**。
- `@deepseek-ai/dsh-session-store` 的默认导出是 `SessionStore` 服务类，另导出 `Session` 类 + `appendPluginRecord` + `pluginRecordOf` + `foldSurface`。

**本仓命中点**：

| 文件 | 现导入 | 迁移 |
|---|---|---|
| `packages/dsh-smart-assistant/src/host/observability.ts:26` | `import { Session, appendPluginRecord, type PluginRecordMap, type SessionSeq } from '@deepseek-ai/dsh-session'` | `Session` 在 0.3.0 是 **interface**（type-only），`appendPluginRecord` 迁到 `dsh-session-store`。**两个值导入要拆成两条 import**；`Session` 用作类型注解处保留 `dsh-session`，值进口改 `dsh-session-store` |
| `tests/host/observability.spec.ts:6` | `import { SessionId, SessionStore, pluginRecordOf } from '@deepseek-ai/dsh-session'` | `SessionStore` / `pluginRecordOf` 从 `dsh-session-store` 进；`SessionId` 仍在 `dsh-session` |
| 其余 13 个 `src/host/*.ts` | 只有 `SessionId`（值，仍在）、`type Session`（类型），`session/event` 等 | **无需改**（已核对 0.3.0 的 `SessionId` 仍是值导出） |

**上游迁移指南给的表**（手册 §01.2 转述，注意它没展开本仓这种用法）：`Session`/`SessionStore` 作值时从 `dsh-session-store`；类型注解继续用 `dsh-session` 的 interface；`foldSurface` 从 `dsh-session-store`；`SurfaceManager` 不再导出，改读 `session.surface`。

**本仓另有风险**：`observability.ts` 的 `declare module '@deepseek-ai/dsh-session/types'` 扩充 `PluginRecordMap`——在 0.3.0 中 `PluginRecordMap` 仍在 `dsh-session` 的 `types.ts` 里（第 537 行），**这个 declare module 保留即可**。但 `PluginRecordMap` 的注册实效由 `session-store` 读，需类型回归。

### C. P1 · `patches/cabinet-core.patch.yml` 里的**死覆盖**（无害但会骗人）

`- id: tool-working-directory disabled: true`（手册 §02.4：0.3.0 起 `@deepseek-ai/dsh-tool-working-directory` 包和 `working_directory` 模型工具**已删除**）。本仓这条覆盖在 0.3.0 上**指向一个不存在的行**，是 no-op。它**不会**让启动失败（patch 按 id 找不到行一般无副作用），但会让人**以为 cwd 改造风险被守住了**——实际上 0.3.0 的 `working-directory`（**注意行名是 `working-directory`，不是 `tool-working-directory`**）仍存在且管着 cwd。

**同时**：手册 §01.9 说模型请求里的 cwd 行改由 `@deepseek-ai/dsh-working-directory-context` 提供，而 0.3.0 的 base patch 已自动带 `working-directory-context` 行；本仓没有引用它，**无需改**，但「cwd 逃逸护栏」依赖的 `tool-working-directory` 已不存在，需要确认没有别的路径能改 cwd（原生已无该工具 → 护栏自然成立，但注释要改，避免误导）。

### D. P1 · 测试装置里两个已删包的硬引用（**不改则测试装不上/起不来**）

| 位置 | 问题 |
|---|---|
| 根 `package.json:152` | devDependency `@deepseek-ai/dsh-tool-executor-native: workspace:*` → 0.3.0 无此包 |
| `tests/host/cabinet-composition.spec.ts:59` | `HOST_PLANE` 行 `['tool-executor-native', '@deepseek-ai/dsh-tool-executor-native']` → 0.3.0 无此包名 |
| `tests/host/companion-and-mcp-containment.spec.ts:41` | 同上 |
| `tests/host/helpers/real-cabinet-harness.ts` | 用 `mountAgentLoopTestDependencies(ctx, { tools: { mode: 'native' } })`——0.3.0 会挂 `NativeToolRegistry`（`tool-registry-native` 的服务），本仓**无需**画蛇添足，但 `HOST_PLANE` 行名必须换 |
| `tsconfig.tsx.json` | 8 条指向已删包的 path alias 会指不到路径 |

**注意一个反直觉点**：`@deepseek-ai/dsh-tool-executor-native` 这个名字在 0.3.0 的**包**没了，但根 `package.json` 若仍留着它，`pnpm install` 会直接失败（workspace 解析不到）。这是升级后第一步就会炸的地方。

---

## 四、迁移手册**盲区**（本轮新发现，必须显性化）

### 盲区 1 · `tool-fs.applyPatch`「跟随 edit」的真正杀伤面在**用户 profile**，而手册只提醒了「你自己的组合」

手册 §02.2 说「不要 `apply_patch` 就在 profile 的 `cordis.patch.yml` 或 preset 的 `tool-fs` 行写 `applyPatch: false`」。**但本仓用户安装的是分发包**：如果用户在自己 profile 的 patch 里**没有**写 `tool-fs` 行，0.3.0 的 base `tool-fs` 行是**未设 `applyPatch`**（0.3.0 base patch 里 `- id: tool-fs` 只有 name 没有 config，见已安装全局 `dsh-base/cordis.patch.yml:315-316`）→ `resolveConfig` 取 `config.applyPatch ?? config.edit` → `edit` 默认 true → **`apply_patch` 真的会出现在模型工具表里**。

本仓自己 `cabinet-core.patch.yml:316-320` 是显式 `applyPatch: false`，**这一层安全**。但：
- **本仓的 `headless.patch.yml` 没有显式写 `applyPatch: false`**（它只禁用 `tool-bash`/`tool-pwsh` 等）。headless 场景下走 `dsh-base` 的 `tool-fs` 行，`edit` 默认 true → **headless 下 `apply_patch` 会长出来**。这是手册说的「不要 `apply_patch` 就在……写 `applyPatch: false`」的**本仓漏点**。
- 本仓 `tests/host/cabinet-composition.spec.ts:663` 有一条断言「hoists tool-fs globally with applyPatch=false」守着 `cabinet-core`，**但没有任何测试守 headless 的 `tool-fs`**。

**取证**：已安装全局 `dsh-base/cordis.patch.yml`（0.3.0-rc.2）第 315-316 行 `- id: tool-fs / name: '@deepseek-ai/dsh-tool-fs'` 无 `config`；`tool-fs/src/index.ts` 的 `resolveConfig` 是 `{ ...config, applyPatch: config.applyPatch ?? config.edit }`，`edit` 的 `Config` 默认 `true`。

### 盲区 2 · `dsh-session` 拆包的「值导入」迁移表，手册只用一句话带过；本仓这类**混合导入**会被简单替换坑到

手册 §01.2 的第 2 点只说「`Session`/`SessionStore` 作值时从 `dsh-session-store` 导入；类型注解继续用 `dsh-session` 的 interface」。本仓有两处**混合导入**（同一行里既有值又用 `type` 修饰）：

- `observability.ts:26`：`import { Session, appendPluginRecord, type PluginRecordMap, type SessionSeq } from '@deepseek-ai/dsh-session'`
  - 0.3.0 后：`Session` 是 interface，**不能**再作值导入（它现在只在 `dsh-session` 里是 type），`appendPluginRecord` 在 `dsh-session-store`。
  - 机械替换会写成 `import { Session, appendPluginRecord } from '@deepseek-ai/dsh-session-store'`：**能编译**（`session-store` 确实值导出 `Session` 类），但**语义变了**——`Session` 类 vs interface 在类型上不是一回事（`Session` 接口有 `session.surface` 等新成员），需看 `observability.ts` 里 `Session` 的用法是「类型注解」还是「 `instanceof` / 构造」。
- `tests/host/observability.spec.ts:6`：`SessionStore` 是值（`new SessionStore(ctx)`），必须从 `dsh-session-store` 进，且**该包默认导出才是 `SessionStore` 服务类**，命名导出里也有 `SessionStore`（注意区分 default 与 named）。

### 盲区 3 · 0.3.0 的 `dsh-base` **自己就插了 `agent-preset-registry`**（disabled: true），与本仓 `headless.patch.yml` 的 insert 行可能冲突

零点：已安装 `dsh-base/cordis.patch.yml:185-187` 有 `- id: agent-preset-registry / name: '@deepseek-ai/dsh-agent-preset-registry' / disabled: true` 行；本仓 `headless.patch.yml` 用 `- insert:` 又插了一个同 id 的 `agent-preset-registry` 行（`config.default: cabinet-general`）。

**这是本仓 `headless` 组合的既有做法**（BUG-172 引入，用来在 headless 下让 `cabinet-host` 解析 `cabinet-general`）。0.3.0 的 `dsh-headless/cordis.patch.yml` **现在自己就 `- id: agent-preset-registry disabled: false`**（见已安装全局 `dsh-headless/cordis.patch.yml` 第 12-13 行），所以本仓 headless 的 insert 可能**变成重复行**或与官方行 id 撞车（`insert` 同 id 是否被允许、后行是否覆盖前行，取决于 loader 的 YAML 1.2 规则——手册 §01.3 说 Loader 1.0.0-rc.9 起「拒绝 malformed entry」）。**必须在升级后实跑 headless composition 才能确认**，不能靠推断。

### 盲区 4 · 手册 §B 描述的是「`ethan` 分支 + 四套语料」仓库，**不是本仓**

迁移手册 `08-upgrade-plan.md` §B 写的是 `git read-tree -u --reset dsh-v0.3.0-rc.2` + 回填 5 个本地目录 + 重基第 6 项例外——那是**上游产品树仓库（deepseek-harness 自己的产品树 + 四套语料）**的同步流程。本仓 `ai_dsh_assitant` 是**独立的外部插件仓库**，`vendor/dsh` 只是一个 submodule，**不能**照抄 `read-tree`。本仓的唯一合法路径是 [`pnpm sync-dsh -- --tag dsh-v0.3.0-rc.2 --confirm-human-sync`](../../../../tools/maintenance/sync-dsh.ts)，且它的前置检查在 `syncPreconditionProblems`（`tools/maintenance/sync-bookkeeping.ts`），会拒绝脏工作树等。

### 盲区 5 · 「4 个已删包」在根 `package.json` / `tsconfig.tsx.json` 的遗留，手册的「1 分钟自检」不扫 `tsconfig` / 根 devDeps

手册 §二 的扫描命令扫的是「已删除 / 已改名 / 已退役的包」，但示例命令只 `rg` 源码目录，**没扫 `tsconfig.tsx.json` 的 path alias 与根 `package.json` 的 devDependencies**。本仓这 8 条 alias + 1 条 devDep 全部在那面，**照手册跑一遍会以为「命中为 0，无需改动」**，结果 `pnpm install` 或 `pnpm typecheck` 第一步就挂。

（补充佐证：手册 §三 P0 第 4 条说「导入 `@deepseek-ai/dsh-tool-executor-*`…的旧包路径 → 解析失败」——本仓这些路径在 `tsconfig` alias 与根 devDep 里，正属于这一类。）

---

## 五、本仓**不**需要改动的地方（避免过度改造）

| 面 | 为什么不动 |
|---|---|
| `src/core/` | 零 `@deepseek-ai/*` 依赖（设计约束），升级不影响 |
| 13 个只用 `SessionId` / `type Session` 的 `src/host/*.ts` | `SessionId` 在 0.3.0 仍是 `dsh-session` 的值导出；`type Session` 仍是 interface |
| `system-prompt/assemble` / `tools.restrict` / `tools/change` / `tools/pre-execute` / `ctx.tools.guard` | 0.3.0 仍在（`ToolExecutionInput.parent` 形状变了，本仓未读 `.parent`） |
| `ctx.schedule` | 0.2.2 已切到 Host 级分页 + RRULE，0.3.0 未再变 |
| `ctx.sessionQuery` | 0.3.0 的 `session-query` 只多了 `getListMetadata` / `inspectSession`，`searchSessions` 形状未变 |
| `headless` 的 persona / 工具隔离 | BUG-172 的 headless overlay 逻辑与 0.3.0 的 `dsh-headless` 官方 patch 方向一致；**只需核对 `agent-preset-registry` 行不撞车**（§四-盲区 3） |
| `cabinet-core` / `executive-shell` 的 30+ 条 `- id:` 裸覆盖 | 已逐条核对：0.3.0 的 base/web-app patch **仍存在**这些 id（`ui-plugin-manager` / `entry-customization` / `ui-sidebar-terminal` / `ui-trajectory` / `ui-brand-official` / `ui-open-in-app` / `ui-permission` / `ui-agent-preset` / `ui-plan` / `ui-skill` / `ui-goal` / `ui-settings-shell` / `ui-settings-agent-loop` / `ui-settings-subagent` / `ui-settings-web-search` / `ui-shortcuts` / `ui-settings-session-log` / `session-log-download` / `command-feedback` / `ui-message-feedback` / `ui-agent-team` / `skill-office` / `permission` / `message-feedback` / `session-query-sqlite` / `tool-skill` / `tool-fs` / `locale` / `ui-chat`）；**唯一确认已消失的是 `tool-working-directory` 与 `ui-settings-plugins` / `ui-settings-plugin-inventory` 三条**（后两条见 §三-C 同族：`ui-settings-plugins` 在 0.3.0 是**已删包** `dsh-client-ui-settings-plugins` 对应行，本仓 `executive-shell.patch.yml` 里还有 `- id: ui-settings-plugins disabled: true` 与 `- id: ui-settings-plugin-inventory disabled: true` 两条**死覆盖**——它们在 0.3.0 已经不存在） |

> **重复强调**：`executive-shell.patch.yml` 的 `ui-settings-plugins` / `ui-settings-plugin-inventory` 两条 + `cabinet-core.patch.yml` 的 `tool-working-directory` 一条 = 3 条指向已删行的死覆盖。它们无害，但**必须显性化**，否则会在下次升级时误导人以为这些面还活着。

---

## 六、上游 0.3.0-rc.2 已安装全局包 vs 钉住的 vendor（核对用）

| 项 | 0.3.0-rc.2 全局包 | 本仓钉住的 0.2.2-rc.5 |
|---|---|---|
| `dsh-base` `session` 行 name | `@deepseek-ai/dsh-session-store` | `@deepseek-ai/dsh-session` |
| `dsh-base` `tools` 行后 | `- id: tool-registry-native` | `- id: tool-executor-native` |
| `dsh-base` `agent-preset-registry` | 存在（`disabled: true`） | 存在（在 web-app 层） |
| `dsh-base` `tool-working-directory` | **不存在** | 存在 |
| `dsh-web-app` `ui-settings-plugins` 行 | **不存在** | 存在 |
| `dsh-web-app` `ui-settings-plugin-inventory` 行 | **不存在** | 存在 |
| `dsh-headless` `agent-preset-registry` | `disabled: false` | 无此行（本仓靠 overlay insert） |
| `dsh-base` `session-query-sqlite` | `path: ':memory:'` + `openAt: never` | 同（本仓覆写为 `first-search` + 持久化 path） |
| `dsh-base` `tool-fs` 行 config | 无（→ `applyPatch` 跟随 `edit=true`） | 无 |

---

## 七、可能的升级路径（**只是路径，不是授权**）

1. **前置评估（本材料即起点）** → 立项升级 issue 卡、写切片台账。
2. **升 pin**：`pnpm sync-dsh -- --tag dsh-v0.3.0-rc.2 --confirm-human-sync`（**必须人类确定性、显性化提出**，见 AGENTS.md 硬规则 1）。该脚本会：fetch tag → checkout → 写 `vendor/UPSTREAM.md` → 按 `engines.node`/`engines.dsh` 门禁 → install → typecheck → 仅在 typecheck 通过后写 `release-verification.json` 的 `verified`。
3. **改根 devDeps + tsconfig alias + 测试装置**（P0 清单 D → 改 `dsh-tool-executor-native` → `dsh-tool-registry-native`，删 8 条死 alias）。
4. **改 `observability.ts` + `observability.spec.ts` 的 session 导入**（P0 清单 B）。
5. **抬 `engines.node` / `engines.dsh` + 升包版本**（P0 清单 A），同步测试/门禁/文档/安装手册里的旧 range 文案。
6. **清 3 条死覆盖 + `headless.patch.yml` 显式 `applyPatch: false`**（盲区 1、3、5）。
7. **React 19 评估**（package.json `react` / `devDependencies` / `vitest.config.ts` 的 react 解析；本仓没有打包 React，风险主要是测试环境）。
8. **验**：`pnpm check`（含 `pnpm verify` Gate 2 的 5 条 DSH 跨版本护栏 + Gate 6a 的 `engines` 门禁）→ `pnpm e2e` 12 条旅程 → `pnpm check:ci`（release 矩阵）。

> **不要照抄手册 §B 的 `read-tree` 流程**（见盲区 4）。

---

## 八、待复核的开放项（升级后由 typecheck / 测试兜底，本文不下定论）

| 项 | 需要看的 |
|---|---|
| `ToolExecutionInput.parent` 新形状 | 本仓 `ifc-hooks.ts` 的 `tools/pre-execute` 钩子是否读 `.parent`；typecheck 会报 |
| `list_agents` 返回 `{ capacity, agents }` | `tests/host/*` 与 `probes` 的断言形状 |
| `ui-primitives` 包根导入 vs `/client` | `src/client/contract/primitives.tsx` 是否要切 specifier |
| 主题 | `src/client/contract/theme.ts` 是否依赖旧 `hooks.theme` |
| `agent-preset-registry` 重复行 | headless composition 实跑 |
| React 19 测试环境 | `vitest.config.ts:183-185` 的 react 解析与 `@testing-library/react@^16.3.3` 兼容 |
| `@deepseek-ai/dsh-workspace` / `sessionController` 签名 | 全仓 `ctx.sessionController` / `sessionController.create` 调用面；0.3.0 的 `api/session-controller` 是否变了 `create` 入参 |
| 持久化单向兼容 | 0.3.0 写的 16 种事件旧进程读不了；本仓未写这些事件，但**若用户用 0.3.0 跑过再回滚 0.2.2**，共享 sessions 目录会踩 |

---

## 九、取证命令索引（可复跑）

```sh
# 1) 已删/改名包在根配置与 tsconfig 的遗留（手册自检扫不到的面）
grep -rn "dsh-tool-executor\|dsh-tool-office\|dsh-tool-working-directory\|dsh-cua-bundle\|dsh-client-ui-settings-plugins\|dsh-personalized-recommendations\|ptc-runtime-python\|dsh-experimental-cua-macos" \
  package.json pnpm-workspace.yaml packages/dsh-smart-assistant/package.json tsconfig*.json vitest.config.ts

# 2) session 拆包的值导入
grep -rn "from '@deepseek-ai/dsh-session'" packages/dsh-smart-assistant/src tests checks tools probes

# 3) 0.3.0 base/web-app patch 行 id 是否存在
G=~/.nvm/versions/node/v24.23.0/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai
for id in <row ids...>; do grep -l "id: $id\b" $G/dsh-base/cordis.patch.yml $G/dsh-web-app/cordis.patch.yml $G/dsh-headless/cordis.patch.yml; done

# 4) 0.3.0 的 tool-fs 默认语义
curl -s https://raw.githubusercontent.com/deepseek-ai/deepseek-harness/dsh-v0.3.0-rc.2/packages/fs/tool-fs/src/index.ts | grep -n "applyPatch: config.applyPatch"

# 5) 0.3.0 兼容性预检实现
curl -s https://raw.githubusercontent.com/deepseek-ai/deepseek-harness/dsh-v0.3.0-rc.2/packages/boot/app-boot/src/plugin-compatibility.ts
```

---

## 十、诚实边界

- 本材料是**静态研究**：没跑 typecheck / 测试 / 真实启动（升级前 `vendor/dsh` 还是 0.2.2，跑了也不说明 0.3.0 的事）。
- 「不命中」的判定基于全仓扫描（排除 `vendor/`、`runtime/`、`packages/*/lib`、`_backlog/_archive`），未逐文件读每个 `src/host/*.ts`；升级后 typecheck 是最终裁判。
- 对 0.3.0 的结论多来自「已安装全局包的 `cordis.patch.yml` + GitHub tag 源码」，不是本仓钉住源码——升级后以本仓 `vendor/dsh` 为准再复核一遍 §五 的 id 清单。
- §七 是**路径**，不是授权；动 `vendor/dsh` 钉位必须经人类显性化要求 + `pnpm sync-dsh -- --tag … --confirm-human-sync`。

---

## 十一、第二轮深挖：新增两条 P0 级发现（经独立复现，2026-12-15）

> 本轮用**已安装的 0.3.0-rc.2 全局包** + **Cordis 4.2.0 源码**做了独立复现，不是纸面推断。新增的这两条不在 §一 的初版结论里，且都**不在**迁移手册的显式条目里——属于手册盲区（§四）的延伸。

### 发现 A · 客户端 `provideOptionalService` 读 `ctx.root`：0.3.0 一挂载就抛错（**P0**）

**手册怎么说**（`docs/upgrade-guide/v0.2.2-rc.2/cordis-root-and-intercept-metadata/guide.zh.md`）：

> `ctx.root` 不再存在。根上下文改为 `ctx[Context.root]`；`Context.root` 是 `Context` 类上导出的 symbol。**在插件内读取 `ctx.root` 会抛出 `cannot get property "root" without inject`**。
> 迁移：将所有 `ctx.root` 替换为 `ctx[Context.root]`，并从 `@deepseek-ai/cordis` 以值的形式导入 `Context`。

**本仓命中点**（初版扫描漏掉——当时的 grep 只扫了 `src/host/`，没扫 `src/client/`）：

`packages/dsh-smart-assistant/src/client/contract/runtime.ts` 全文件围绕 `ctx.root`：

```ts
const map = optSvc.get(ctx.root) ?? new Map<...>()       // L12
optSvc.set(ctx.root, map)                                 // L13
optSub.get(ctx.root)?.forEach(...)                        // L17
const stack = ctx.root != null ? optSvc.get(ctx.root)?.get(name) : undefined   // L46
if (ctx.root == null) return () => {}                     // L57
const set = optSub.get(ctx.root) ?? new Set<() => void>() // L58
```

而 `ClientContext`（`src/client/contract/contracts.ts:104`）把 `root: object` 声明成了**必填**结构成员。

**为什么 0.2.2 上能跑、0.3.0 上必炸**：

| | 0.2.2（vendor/dsh 钉位） | 0.3.0-rc.2（全局已装） |
|---|---|---|
| 浏览器 cordis 版本 | `4.1.0`（`dsh-client-web` 依赖 `workspace:~` → vendor cordis 4.1） | `~4.2.0`（`dsh-web-frontend` 依赖） |
| `ctx.root` | 存在：构造器 `this.root = self`；子 fiber 读 `.root` 返回**根 ctx** | **已移除**：只保留 `this[symbols.root] = self` + `static root = symbols.root`；子 fiber 读 `ctx.root` → **抛 `cannot get property "root" without inject`** |

**独立复现（本轮实测）**：

```js
// cordis 4.2.0（全局 0.3.0-rc.2 的 @deepseek-ai/cordis）
const ctx = new Context()
const fiber = ctx.plugin({ apply(c) { /* c.root */ } })
await fiber.await()
c.root  →  THROW: cannot get property "root" without inject
```

**触发路径**（不是边缘，是**必然**）：

1. `src/client/index.ts:102-104` 在插件 `apply` 里连调三次 `registerOptionalBridge(ctx, 'sessions' | 'remote' | 'remote.userQuestions')`；
2. `registerOptionalBridge` 里 `ctx.inject([name], scope => { ... scope.effect(() => provideOptionalService(ctx, name, svc), ...) })`；
3. `cfg.inject` 是**声明式依赖**：只要该服务在插件激活时已提供（`sessions` 在真实 Web 运行时由 `u0000iSession` 提供服务，`SlotTestRuntime` 里也 `ctx.provide('sessions', ...)` 了），`ctx.plugin` 的 fiber 就立刻激活，`scope.effect(install, label)` 会**同步执行** `install()`；
4. `install()` 第一行就是 `optSvc.get(ctx.root)` → 在 4.2 里子 fiber 读 `ctx.root` **同步抛错** → `provideOptionalService` 抛 → 该 `ctx.effect` 的安装失败 → **这就是 `apply` 链路里的未捕获错误**。

**为什么现有测试抓不到**：

- 客户端测试（`tests/client/slot-runtime-integration.spec.ts` 等）走 `SlotTestRuntime`，其 `Context` 来自 `vitest.config.ts` 的 alias → `vendor/dsh/vendor/cordis/src` → **4.1.0**（有 `ctx.root`）。
- 升级 `vendor/dsh` 后 alias 指向 4.2.0，**这些测试会立刻复现**（这是好事：升级 pin 后 typecheck/测试第一步就会亮红）。
- 但**生产浏览器**在 `dsh-web-frontend`（cordis ~4.2）上加载时，**不经 typecheck** → 直接炸在运行时。

**修的形态**（等实施卡落定，不是本轮授权）：把 `ctx.root` 换成 `ctx[Context.root]`，`Context` 从 `@deepseek-ai/cordis` 以**值**导入；`ClientContext` 的 `root: object` 成员改成符号访问（`root: object` 的语义也变了——现在它是 `ctx[Context.root]` 返回的 root context）。**注意**：client bundle 的 `PLATFORM_MODULES` 已含 `@deepseek-ai/cordis`（`tsdown.config.ts:23-26`），所以从 cordis 值导入 `Context` 不需要改 externals。

### 发现 B · `headless.patch.yml` 的 `insert agent-preset-registry` 在 0.3.0 变成**重复 id 行**（P1，判定为**行为安全但应清理**）

**事实**：

- 0.2.2：`dsh-base` **没有** `agent-preset-registry` 行（只在 `web-app` 里有）；headless 靠本仓 `headless.patch.yml` 的 `- insert:` 补一行，这是 BUG-172 的既有做法。
- 0.3.0：`dsh-base/cordis.patch.yml:185-187` **自己就有**一行 `- id: agent-preset-registry / name: '@deepseek-ai/dsh-agent-preset-registry' / disabled: true`；`dsh-headless/cordis.patch.yml:12-13` 又把它是 `disabled: false`。
- `applyEntryPatches` 的 `insert` 是 `data.push(...clone)` —— **按列表追加，不按 id 去重**（`vendor/include/src/patch.ts:78-81`）。

**那到底坏不坏**（经读 `loader/src/config/group.ts:53` 验证）：

- `group.update()` 用 `newMap = Object.fromEntries(config.map(...))` —— **同 id 时后者覆盖前者**；
- 本仓插入的行在列表**尾部**（base 行在前），所以 `newMap['agent-preset-registry']` 取到的是**本仓的行**（`config: { default: 'cabinet-general' }`，**没有** `disabled`）；
- 结果是：**启用 + default=cabinet-general** —— 与 0.3.0 官方 headless 想要的效果（`disabled: false`）**一致**，也**比官方更具体**（带 default）。

**判定**：**行为上不冲突，但有两个隐患**：
1. entries 列表里存在**两行同 id 的 option**（`Object.fromEntries` 静默去重，但 `composeEntries` 结果里确实是重复项）——dump-config 与任何按数组遍历的校验会看到重复项；
2. 语义脆：哪天 loader 改了同 id 处理（比如抛错）或上游把 `insert` 改成强校验，这行会冒出来成为新故障。
**建议**：升级后实跑 headless composition（`tests/host/cabinet-composition.spec.ts` 的 BUG-172 套件 + `dev-task` 冒烟）确认，然后**把 `headless.patch.yml` 的 insert 改为对既有行做 config override**（`- id: agent-preset-registry / config: { default: cabinet-general }`），不新增第二行。

### 发现 C（复核，非新） · `ctx.root` 之外再确认「无其他 4.2 破面」

- `Service.config` / `Service.resolveConfig` / `symbols.metadata`：全仓扫描 **0 命中**（本仓不实现 Cordis Service 子类）。
- `ctx.isolate(...)` 回退行为：本仓 `src/client` 未用 `ctx.isolate`（0 命中）。
- `ctx.parallel()`：0 命中（本仓用 `Promise.all`）。
- 所以 **`ctx.root` 是 Cordis 4.2 升级里本仓唯一的真实破面**（§十一-A 已覆盖）。

### 发现 D（复核） · `dsh-session` 拆包在「值导入」上的真实现状（补 §三-B）

- 0.3.0 的 `@deepseek-ai/dsh-session` **根入口** 仍值导出 `SessionId`、`SessionSeq`、`SESSION_FORMAT_VERSION`、`buildForkSeed`、`isSurfaceEvent` 等（`packages/core/session/src/index.ts` 已核），**不**导出 `Session` 类、`SessionStore`、`appendPluginRecord`、`pluginRecordOf`、`foldSurface`。
- `@deepseek-ai/dsh-session-store` 默认导出 `SessionStore` 服务类，另有 `Session` 类值导出 + `appendPluginRecord` + `pluginRecordOf` + `foldSurface`（已核 `packages/core/session-store/src/index.ts:48-52, 156, 172, 211, 608, 795`）。
- → 与 §三-B 的迁移表一致，**无新增命中点**；`observability.ts` + `observability.spec.ts` 两处仍是本仓的唯二值导入点。

---

## 十二、给实施卡的分片建议（**不是授权**，只是把本轮证据落成切片台账雏形）

| 片 | 内容 | 命令/证据 |
|---|---|---|
| S0 | 升 pin + 全量 typecheck 暴露所有编译面 | `pnpm sync-dsh -- --tag dsh-v0.3.0-rc.2 --confirm-human-sync`（须人类显性化要求）；`pnpm typecheck` |
| S1 | `engines.node` / `engines.dsh` / 包版本断代 + 同步门禁/测试/文档里的旧 range | `pnpm verify` Gate 6a（vendor-release）；grep 旧 range |
| S2 | 根 devDeps + `tsconfig.tsx.json` 8 条死 alias + 两处 `HOST_PLANE` 的 `tool-executor-native` → `tool-registry-native`/删 | `pnpm install`、`pnpm typecheck`、`cabinet-composition.spec.ts` |
| S3 | session 拆包值导入（`observability.ts` + `observability.spec.ts`） | `pnpm typecheck`；`observability.spec.ts` |
| S4 | **客户端 `ctx.root` → `ctx[Context.root]`**（§十一-A）+ `ClientContext.root` 类型 | `tests/client/*`；`pnpm check` |
| S5 | 3 条死覆盖清理（`tool-working-directory` / `ui-settings-plugins` / `ui-settings-plugin-inventory`）+ `headless.patch.yml` 的 `applyPatch: false` + `agent-preset-registry` 行改 override | `cabinet-composition.spec.ts`；`--dump-config`；headless 冒烟 |
| S6 | React 19 评估 + `vitest.config.ts` 的 react 解析 + `@types/react`；`ui-primitives` 根导入是否切 `/client` | `pnpm typecheck`；`tests/client` |
| S7 | 收口：`docs/contracts/product.md`、`README.md`、`export-dist.ts` 安装手册、`release-verification.json` | `pnpm check`、`pnpm e2e`、`pnpm check:ci` |

> 再次声明：以上是**证据映射**，不构成任何源码修改或 pin 调整的授权。动 `vendor/dsh` 钉位唯有人类显性要求 + `pnpm sync-dsh -- --confirm-human-sync`。
