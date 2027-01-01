---
topic: DSH 0.4 host runtime API impact for dsh-smart-assistant
intent: Repo-specific evidence for the 0.3.0-rc.4 -> 0.4.0-rc.2 migration
---

# DSH 0.4 宿主运行时 API 影响：`dsh-smart-assistant` 的升级证据

> 范围：本仓 `packages/dsh-smart-assistant/` 的 Host 运行时 API、组合默认行为、持久化与相关测试。基线 `vendor/dsh = dsh-v0.3.0-rc.4`；对照目标为 `/Users/bowhead/deepseek-harness` 的 `dsh-v0.4.0-rc.2`（`git describe --tags --exact-match` 实测）。本页只记影响与交接，不代替迁移计划和实施卡。
>
> 取证方式：仓内源码用 `rg`/逐段阅读；上游用 `git show dsh-v0.4.0-rc.2:<path>`、`git diff dsh-v0.3.0-rc.4 dsh-v0.4.0-rc.2 -- <path>`。没有改 `vendor/dsh`，也没有在目标树上跑 typecheck 或测试。

## 一、结论摘要

- **P0 安装/运行阻断是引擎预检，不是 Host API**：包声明的 `engines.dsh` 是严格的 `<0.4.0-0`，连 `0.4.0-rc.2` 也拒绝；不改会在安装或启动预检阶段直接跳过/禁用，源码修得再好也不会激活。
- **P0 编译阻断是 LLM 类型图搬家**：`src/host/brain-hooks.ts` 仍向 `@deepseek-ai/dsh-llm` 合并 `MessageSourceMap`；目标要求合并到 `@deepseek-ai/dsh-llm/types`。这是类型面问题，预编译 JS 不会因此立刻坏，但 `pnpm typecheck` 和类型发布不可信。
- **P0 测试编译阻断是 Workspace v3 删除 `Workspace.path`**：生产代码已经不用它，只有 3 个测试文件还在读写该字段。
- **核心结论：`session_recall` 继续使用 `ctx.sessionQuery`，不迁 `ctx.sessionSearch`**。`searchSessions`、`listSessions`、`filterEvents`、`readTitleSnapshots`、`observeSession` 以及 `session-query-sqlite` 的 `openAt` 都在 0.4 保留；本仓自己把该行打开成 `first-search`，这条覆盖必须保留。新 `sessionSearch` 是侧栏/实验模型工具的另一个服务，不替换本仓受控召回。
- 下列 Host 面在目标源码中签名兼容、仓内也没有被删符号命中：`sessionController`、`workspaceRegistry`、`schedule`、subagent (`startActivation`/`sendMessage`/`interrupt`)、agent registry、tools registry、skills provider、Cordis 事件/定时器、Session 事件与插件记录类型。
- **P1 需要产品口径拍板的新默认行为**：0.4 base 默认开启 `session-environment`，会把 Workspace 环境中除主目录外的文件夹注册为可写根；本包现有合同不承认这些根。另有标题模型从会话主路由变为 DeepSeek Flash `automatic`、Web 默认开启产品遥测、Workspace 主目录可被原生 UI 改写导致本包按路径 `create` 可能分裂工作区。

## 二、受影响仓内表面总表

| 表面 | 仓内证据 | 目标 0.4 对照 | 优先级 / 动作 |
|---|---|---|---|
| 安装与启动预检 | `packages/dsh-smart-assistant/package.json:18`；根/包版本与 `_dist/安装手册.md` | `/Users/bowhead/deepseek-harness/packages/boot/app-boot/src/plugin-compatibility.ts:51-71` | **P0**：放宽 `engines.dsh`，同步版本载体；见下 |
| LLM `MessageSourceMap` | `packages/dsh-smart-assistant/src/host/brain-hooks.ts:15,27-42`；`src/core/roster/sources.ts:2` | `/Users/bowhead/deepseek-harness/docs/upgrade-guide/v0.4.0-alpha.3/llm-type-map-declarations/guide.md` | **P0**：声明模块改 `/types`，只改类型面 |
| Workspace 测试字段 | `tests/host/cabinet-real-controller-seams.spec.ts:65,80`；`tests/host/cabinet-service-contracts.spec.ts:70`；`tests/host/cabinet-host-and-roster.spec.ts:657` | `/Users/bowhead/deepseek-harness/packages/workspace/workspace/src/index.ts`（`Workspace.path` 删除）；适用指南 `.../v0.4.0-alpha.1/workspace-environment/guide.md` | **P0**：测试改为读 `defaultEnvironmentId` + `environments.mainDirectory()` |
| `sessionQuery` / `session_recall` | `src/host/tools/session-recall-tool.ts:293,363`；`patches/cabinet-core.patch.yml:298-303` | `/Users/bowhead/deepseek-harness/packages/session-query/session-query/src/index.ts:172-215`；新服务 `packages/session-search/session-search/src/index.ts` | **P2，明确不改**：保留 `sessionQuery`、保留 `openAt: first-search` 覆盖 |
| `sessionController` | `src/host/seat-lifecycle.ts:613,618`；`src/host/routes/state-route.ts:97-130`；`src/host/dispatch-coordinator.ts:1454-1490` | `/Users/bowhead/deepseek-harness/packages/api/session-controller/src/index.ts:216-279,258`；`src/types.ts:247-279` | **P2，不改**：`list/create/rename/resolveAgent` 均在；仅复合 workspace 的 cwd 语义变化见 P1 |
| `workspaceRegistry` | 生产调用只用 `create/list/get/delete/archiveSession/unarchiveSession/pinSession/unpinSession/archivedSessionIds/pinnedSessionIds`；如 `src/host/seat-lifecycle.ts:578,839-865` | `/Users/bowhead/deepseek-harness/packages/workspace/workspace/src/index.ts:458,568-721,968-1010` | **P2，不改**；`Workspace.path` 仅在测试里，主目录语义风险见 P1 |
| `schedule` | `src/host/schedule-helpers.ts:23-141` 只建/找 `target.kind='session'`；`src/host/routine-coordinator.ts:13-14` 仅用类型与 `canonicalizeCronExpression` | `/Users/bowhead/deepseek-harness/packages/schedule/schedule/src/types.ts:343-397,466-505`；`src/index.ts:238`；`src/workspace-targets.ts` | **P2，不改**：session target 不变；新 workspace target 与本包无关 |
| subagent | `src/host/dispatch-coordinator.ts:310,1028-1140,1237-1250` | `/Users/bowhead/deepseek-harness/packages/subagent/subagent/src/index.ts:234-249,357-382`；`src/types.ts:110-270` | **P2，不改**：三入口签名不变；本包未用 `outputSchema`，结果也只读 `stopReason/output/diagnostic` |
| agent 工厂 / 生命周期 | `src/host/service.ts`、`skill-provider.ts:235-243`、`brain-hooks.ts:183,222,238` | `/Users/bowhead/deepseek-harness/packages/core/agent/src/index.ts:544-552`；`runtime-types.ts` 的 `agent/request` | **P2，不改**：只用 `agents.list/get`，不注册 factory；不用 `agent/request-error` |
| tools registry | `src/host/ifc-hooks.ts:626,629-680,817`；`src/host/tool-policy-hooks.ts:238-314` | `/Users/bowhead/deepseek-harness/packages/core/tools/src/index.ts:162,267,370,384,553,580` | **P2，不改**：`register/restrict/guard/getAll/get` 与所用事件不变 |
| skills provider | `src/host/skill-provider.ts:205-243` | `/Users/bowhead/deepseek-harness/packages/skill/skill/src/index.ts:273-290,492-527` | **P2，不改**：`registerProvider` 不变；新增可选 `hostIsOnlyMachine` 本包未消费 |
| Cordis 服务键 / 事件 / 定时器 | `src/roster.ts:18-27`、`src/index.ts:59`、`src/host/roster-bridge.ts:90`；`ctx.on` 已用 `{ prepend: true }`（`ifc-hooks.ts:680`） | 手册 01；目标 vendored Cordis | **P2，不改**：无 `timer` 注入、无点号关联键、无布尔第三参 |
| Session 事件 / 类型图 / 持久化 | `src/host/observability.ts:136-155,299-316`；`src/host/roster-bridge.ts:205-322` | `/Users/bowhead/deepseek-harness/packages/core/session/src/types.ts`；`core/session-store/src/index.ts:156,321-333` | **P2，不改**：新增事件是加法；`PluginRecordMap` 模块路径本来就对；`appendPluginRecord`/`readEvents` 保留 |
| `session-environment` | 本仓未注入/提供该服务；政策见 `src/core/ifc/guard.ts:766-807`、`src/core/ifc/write-approver.ts:89-135`、`docs/contracts/product.md:8` | `/Users/bowhead/deepseek-harness/packages/bundle/base/cordis.patch.yml:278-287`；`packages/session/session-environment/src/index.ts:122` | **P1，建议关闭**：新可写根扩张不在现有合同内 |
| 会话标题辅助模型 | 本包没有 `session-title-llm` 或 `auxiliary-model-session-title` 覆盖 | `/Users/bowhead/deepseek-harness/packages/bundle/base/cordis.patch.yml:67-80`；`packages/llm/auxiliary-model/src/index.ts:100-103` | **P1，建议设 `model: primary`**：恢复 0.3 的“会话主路由” |
| Web 产品遥测 | `packages/dsh-smart-assistant/bootstrap.mjs:856`；`tools/dev/dsh.ts:89`；`patches/cabinet-core.patch.yml:341-344` 只挡 `message-feedback` | `/Users/bowhead/deepseek-harness/packages/bundle/web-app/cordis.patch.yml:44-61`（0.3 同文件 41-55 仅 desktop） | **P1，需口径**：插件 bootstrap 启动的实例默认关；直接用 `dsh web` 的 profile 默认开 |

## 三、P0：安装、编译和测试必须先过

### P0-1 `engines.dsh` 把 `0.4.0-rc.2` 也拒了

`packages/dsh-smart-assistant/package.json:18` 当前为：

```json
"dsh": ">=0.3.0-rc.4 <0.4.0-0"
```

目标预检明确使用 `semver.satisfies(runtimeVersion, range, { includePrerelease: true })`，并且自有 `engines.dsh` **单独决定结果**（`/Users/bowhead/deepseek-harness/packages/boot/app-boot/src/plugin-compatibility.ts:51-71`）。实测：

```sh
node -e "const s=require('./packages/dsh-smart-assistant/node_modules/semver'); for (const r of ['>=0.3.0-rc.4 <0.4.0-0','>=0.3.0-rc.4 <0.4.0']) console.log(r, s.satisfies('0.4.0-rc.2', r, {includePrerelease:true}))"
# >=0.3.0-rc.4 <0.4.0-0 false
# >=0.3.0-rc.4 <0.4.0 true
```

所以这是手册 00/01 的盲点加严版：手册覆盖的 `<0.4.0` 在 rc 阶段放行，而本仓的 `<0.4.0-0` 不放行。**必须把范围改成接受 `0.4.0-rc.2` 且继续接受 `0.4.0` final 的新窗口**（如 `>=0.4.0-rc.2 <0.5.0-0`），并同步包版本、根 README、包 README、`docs/contracts/product.md` 与 `_dist/安装手册.md` 中的旧范围。`allow-version` 只能是临时风险接受，不能当迁移修复。

### P0-2 LLM 类型图声明必须改模块名

仓内唯一根模块合并点是 `src/host/brain-hooks.ts:27-42`：

```ts
declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap { ... }
}
```

目标指南 `/Users/bowhead/deepseek-harness/docs/upgrade-guide/v0.4.0-alpha.3/llm-type-map-declarations/guide.md` 规定 `MessageSourceMap`、`ContentBlockMap`、`FinishReasonMap`、`ModelModalityMap` 改在 `@deepseek-ai/dsh-llm/types` 合并；同时保留根模块声明时，TypeScript 可能丢掉其中一组且不报告合并错误。应改为：

```ts
import type {} from '@deepseek-ai/dsh-llm/types'

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap { /* 既有条目不变 */ }
}
```

`createUserMessage` 与 `ContextFormed` 从根导入仍有效，不需要改值导入。`src/core/roster/sources.ts:2` 的注释也应同步，否则下一轮还会误导。**建议顺手把 Gate 2 的源码检查加上 `/types` 模块名**；当前 `checks/gates/architecture-boundary.ts:396-408` 只检查了 `& ContextFormed`，所以可能绿着但类型已丢。

### P0-3 三个 Host 测试文件还在读已删除的 `Workspace.path`

目标删除 `Workspace.path`（指南 `.../v0.4.0-alpha.1/workspace-environment/guide.md`）；本仓生产 `src/` 没有命中，以下测试会进 `tsconfig.test.json` 的类型检查并直接报属性不存在，运行断言也会恒失败：

- `tests/host/cabinet-real-controller-seams.spec.ts:65,80`
- `tests/host/cabinet-service-contracts.spec.ts:70`
- `tests/host/cabinet-host-and-roster.spec.ts:657`

正确替代是读取 `w.defaultEnvironmentId`，再用 `ctx.workspaceRegistry.environments.mainDirectory(w.defaultEnvironmentId)` 与期望目录比较（可封装一个测试 helper）。不要改成比较 `w.sessionIds` 来代替目录断言，也不要保留旧字段的宽松 `as` 强转。

## 四、P1：静默行为与合同变化

### P1-1 `session-environment` 是真实的可写根扩张，建议关闭

**目标事实**：`dsh-base` 在 0.4 新增并默认挂载 `session-environment`（`/Users/bowhead/deepseek-harness/packages/bundle/base/cordis.patch.yml:284-287`）。该插件在 `agent/pre-step` 记录 `environment/change`，并对某个 Session 所跟随 Workspace 环境中“除主目录及主目录内目录以外”的文件夹逐个调用 `ctx.sandboxPolicy.registerWritableRoot(session, directory)`（`packages/session/session-environment/src/index.ts:122`；筛选规则见 `src/directories.ts:37-45`），同时把这些目录写进模型上下文。Workspace v3 的原生编辑对话框**可以新增/删除文件夹并保存完整资源列表（列表第一个即主目录）**（`packages/client/ui-workspace/src/client/EditProjectDialog.tsx:242-246`；Host 端 `workspace-controller` 的 `updateEnvironment`）。

**本仓现状**：

- 产品合同把受管根限定为“会话 workspace（`header.cwd`）、`<cabinetHome>/`、`<deskDir>/`、显式 `authorizedDirs`”（`docs/contracts/product.md:8-10`）。这里写的是会话自身 workspace，**不是 Workspace 环境的全部文件夹**。
- 原生写审批自动放行只看会话 cwd、desk 与显式 `read-write` 的 `authorizedDirs`（`src/host/ifc-hooks.ts:95-107`；`src/core/ifc/write-approver.ts:89-135`）。
- DSH 文件工具在有效沙箱模式内、不同时请求更宽模式时**不会询问审批**（`/Users/bowhead/deepseek-harness/packages/fs/tool-fs/README.md:80`）。因此新注册的可写根不是“多弹一张卡”，而是直接成为可用写面。
- `cabinet-external` 在守卫里有强制的读/写正向白名单（`src/core/ifc/guard.ts:766-807`），`cabinet-general`/`cabinet-sealed` 没有同等的“只允许 desk/authorizedDirs 写”白名单；它们通常依赖 DSH 沙箱作为写面。正常本包预设不挂 `tool-bash`/`tool-pwsh`，但 `write`/`edit` 与受路径围栏的本地文件 MCP 仍受影响。

**判定**：只有一个文件夹的 Cabinet Workspace 不产生额外授权（筛选器会排除主目录），所以默认路径能跑；但一旦主人在原生 Workspace 编辑里给 `私人幕僚台` 加了第二个文件夹，该 Workspace 下的所有席位（包括 general/sealed，且是同一环境）会共享新的可写根。这是实质性权限扩张，不只是文档缺一句。

| 选项 | 评价 |
|---|---|
| (a) 保持启用并改合同 | 会把“Workspace 环境中的任意附加文件夹”合法化为所有席位的写面，绕过按席位分类的 `authorizedDirs`，不建议在没有明确产品授权时做 |
| **(b) `cabinet-core` 置 `disabled: true`** | **本轮推荐**。本包只依赖单目录 Cabinet Workspace；关闭后仍可创建/启动/归属/归档会话，只是不把额外文件夹变成可写根，也不写 `environment/change`。`cabinet-core` 是 bundle 层，覆盖所有装本插件的 profile（含 headless 使用的 bundle 组合）；仅在确认存在“不装 bundle、单独复用 `headless.patch.yml`”的真实路径时，再在 headless overlay 镜像一行 |
| (c) 改编 guard | 可做为将来需要多文件夹能力时的方案：只把 `seat.authorizedDirs` 中 `read-write` 的根视为可写，环境附加目录仍需逐席授权；但它要改安全合同、守卫与测试，且 DSH 仍会把目录列在模型上下文，本轮不必引入 |

若选 (b)，见 `patches/cabinet-core.patch.yml` 末尾的裸覆盖输入（只改 id、不重写上游 config）：

```yaml
- id: session-environment
  disabled: true
```

同时把该 id 加进 `tests/host/cabinet-composition.spec.ts` 的 `mustDisable`、`docs/contracts/product.md` 的 Vendor Override 台账，并增加“Workspace 加第二文件夹后席位仍不获得额外写根、首轮不落 `environment/change`”的测试。已经跑过 0.4 并写过该事件的旧会话在关闭后仍可读取，事件只是 inert；不要迁数据。

### P1-2 Workspace v3 让本包按目录 `create` 的循环可能分裂 Cabinet Workspace

本包的席位/事项创建都会调用 `workspaceRegistry.create(host.deskDir, '私人幕僚台')`（`src/host/seat-lifecycle.ts:578,749,785,923,1223`；`src/host/matter-coordinator.ts:405,1152`），然后 `sessionController.create({ workspaceId: ws.id, ... })`。目标里：

- `create(path)` 只在**某个 Workspace 的默认环境主目录等于该路径**时复用，否则创建新记录（`/Users/bowhead/deepseek-harness/packages/workspace/workspace/src/index.ts:999-1018`）；
- `sessionController.create` 从 `workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)` 取新会话 cwd（`packages/api/session-controller/src/commands.ts:144-145`）。

因此主人在 0.4 原生对话框里把 `私人幕僚台` 的文件夹重排，使主目录不再是 deskDir，或改掉主目录后，下次 `create(deskDir)` 会返回另一个同名 Workspace。本包没有持久化 workspace id，也没有处理此变化的代码路径；这不是 `Workspace.path` 类型问题，关闭 `session-environment` **也修不了**。建议升级后至少在实机清单里覆盖“修改 Cabinet Workspace 文件夹后重启/轮转席位”，并由实施卡决定：把 workspace id 固化到 `cabinet.yaml`（或按已有成员/标题+资源定位并拒绝误建），或者明确把原生文件夹编辑视为高风险操作并给出 UI/合同说明。

### P1-3 自动标题默认改走 DeepSeek Flash：建议固定 `primary`

0.3 的 `session-title-llm` 未配 `provider/model` 时使用会话日志中已捕获的请求路由（旧源 `git show dsh-v0.3.0-rc.4:packages/session/session-title-llm/src/index.ts` 的 `184-195` 行）。0.4 中：

- base 仍挂 `session-title-llm`，但新增的 `auxiliary-model-session-title` 行没有 `config.model`（`packages/bundle/base/cordis.patch.yml:67-80`）；
- 标题 provider 默认 `defaultModel: 'auxiliary'`、最低 effort（`packages/session/session-title-llm/src/index.ts:167-169`）；
- 共享辅助模型默认 `automatic`，候选顺序是 DeepSeek Flash 登录账号 → DeepSeek Flash API key → 主模型（`packages/llm/auxiliary-model/src/index.ts:96-103`）；指南 `.../v0.4.0-alpha.1/auxiliary-models/guide.md` 也说明这可能改变会话内容流向与计费，且标题请求到不同提供方时可能带上待写 Session 事件。

本包没有自己的标题模型配置；**自动生成标题**（用户新建的主对话/话题等）会受影响。显式标题不受影响：本包对席位、事项、子席的标题都走 `sessionTitle.rename`/`sessionController.rename`（`src/host/dispatch-coordinator.ts:787-801`；`src/host/seat-lifecycle.ts:613-624`），不是 LLM 生成。

**建议**：在 `cabinet-core` 增加一条只含 `config.model` 的覆盖，恢复 0.3 行为：

```yaml
- id: auxiliary-model-session-title
  config:
    model: primary
```

`primary` 会把 `request.route` 传给 slot（`packages/session/session-title-llm/src/index.ts:236`），与旧 `resolveRoute` 的日志路由一致；effort 仍默认 `lowest`。不需要代码改动。测试应断言装入本包后的组合中该行是 `model: primary`；如不覆盖，则必须在用户文档里明确“自动标题改用 DeepSeek Flash，可能改变提供方/计费”，并决定是否接受新数据流向。`session-log-deepseek` 默认开启是两侧都有的旧事实，不是本次新回归；但标题路由一旦脱离主路由，标题请求触发额外会话日志上传的条件会变多。

### P1-4 既有数据可前向读，但回滚到 0.3 需要真实备份

- **插件自有数据**（`cabinet.yaml`、`matters.json`、`dispatches.json`、routines、交付物、sidecar）不依赖 `Workspace.path`，升级不会重写；会话 id 仍有效。
- **Workspace 域**从 v2 升 v3，目标启动时会为每条 v2 记录补默认环境，保留 id/title/Session 成员/顺序；旧 0.3 会拒绝 v3 的 `workspace.json`（指南 `workspace-environment/guide.md`）。因此本包只要启动 0.4，就可能已经把该文件写成 v3。
- **Schedule 域** v3 的合法版本为 `[1, 2]`（`packages/schedule/schedule/src/storage.ts:259`）；本包例程在启动时会创建/编辑原生日程，会触发 v3 写入，旧 0.3 进程随后拒绝该存储。
- **`environment/change`** 是 0.4 新事件；若启用 `session-environment`，会话首轮就会写入，旧版本还拒绝包含该事件的 Session 日志（指南明确写明）。采用 P1-1 的关闭建议可避免产生新的此类事件。
- **索引**：`SESSION_QUERY_SQLITE_SCHEMA_VERSION` 两侧仍为 8；本包自用的 `<cache>/cabinet/session-search.db` 可复用。原生新 `sessionSearch` 用自己的索引（`session-search-sqlite`，与旧库不互开），不是迁移对象。

升级前备份 `workspace.json`/`schedule.json`（或对应 SQLite 存储）与 0.4 启动后已运行过的 Session 日志；不要只备份插件目录。该回滚阻断比手册 00 §零只列 Session 事件更广，属于本仓必知。

### P1-5 Web 默认开启产品遥测，需明确“发布 Web”口径

0.3 的 Web bundle 只在 `profileContext.name === 'desktop'` 时挂 `desktop-product-telemetry`/`product-analytics`；0.4 改为 **Web 且存在 `runtimeVersion` 也挂载**（目标 `packages/bundle/web-app/cordis.patch.yml:44-61`；旧 tag 同文件 `41-55` 对照）。`productAnalytics` 默认 `enabled: true`（`packages/client/product-analytics/src/index.ts:37`），默认策略是 `FEEDBACK,PRODUCT`，除非 `DSH_TELEMETRY_DISABLED` 非空或 `DSH_TELEMETRY_MODE` 排除 `PRODUCT`。它会发送交互事件（消息提交、模型/预设切换、导航、插件管理等）以及设备/账号/环境元数据；不发送提示词、回复与凭据，但可带 Session/Message ID。

本包自己的启动路径已经默认设了 `DSH_TELEMETRY_DISABLED=1`（`packages/dsh-smart-assistant/bootstrap.mjs:856`；开发入口 `tools/dev/dsh.ts:89`），所以**经本包 bootstrap 启动的发布 Web 不受影响**；但用户在自己的普通 Web profile 里安装本插件、直接 `dsh web` 启动时，这个环境变量不在本包控制内，遥测会默认开启。现有合同没有“禁止所有产品遥测”的明文，只有 §一 P0 的本地受管根原则和已禁用的 `message-feedback`（`patches/cabinet-core.patch.yml:341-344`）所体现的离线/隐私取向。建议作为产品口径决策：若“本包安装即承诺不向外部发遥测”，在 `cabinet-core` 关闭这两个 row 并在 override 台账/测试里登记；否则在文档中写明遥测由 DSH 的启动策略决定，仅本包 bootstrap 默认关闭。它不是安装/激活阻断。

## 五、P2：签名兼容、明确不改的宿主面

### `sessionQuery` 与 `sessionSearch` 的边界

- **保留**：`session_recall` 直接取 `ctx.get('sessionQuery')`（`src/host/tools/session-recall-tool.ts:293`），调用 `engine.searchSessions({query, limit}, {signal})`（同文件 `:363`）；返回的 `header` 用于 preset/cwd/origin/事项/子席归属分类，`bestMatch` 用于 `seq`/`snippet`，并配合 `listSessions`/`filterEvents`/`readTitleSnapshots` 做 CJK 词法回退（`:102-220`）。目标 `SessionQueryEngine` 这四个读取面与 `searchSessions` 返回结构都保留（`packages/session-query/session-query/src/index.ts:167-215,270-312`；`src/types.ts:302`），`observeSession` 也保留。
- **不要迁 `ctx.sessionSearch`**：新服务是给侧栏与可选模型搜索工具的独立全文服务，返回按 `SessionSearchField` 的高亮片段，目标是 `sessionId/title/field/snippet/highlights`，没有本包所需的 `SessionRecord.header` 或 `bestMatch`（`packages/session-search/session-search/src/index.ts` 的类型导出及指南 `.../session-search-service/guide.md`）。迁移会迫使重新读 Session 并丢失当前污点/密级分类所需的 header 语义，不属于本轮。
- **保留 `cabinet-core` 的 `session-query-sqlite` 覆盖**：`patches/cabinet-core.patch.yml:298-303` 把 base 的 `openAt: never` 改为 `first-search` 并指向 `dshCachePath('cabinet','session-search.db')`。指南说 `openAt` 不再影响**原生内容搜索**，并未删除 `sessionQuery` 的能力；这条覆盖恰好是本包召回的开关，不能按指南第 1 条误删。base 0.4 另挂 `session-search-sqlite` 只服务 `ctx.sessionSearch`，与这条覆盖并行、不共享数据库。
- 测试建议：`tests/host/cabinet-real-controller-seams.spec.ts` 的 `bootRealWebStack` 确实挂真实 `dsh-session-query-sqlite`，应保留其 SQLite 召回正反例；`createRealCabinetHarness` 仍用 `sessionQuery` 合同桩，不能用它证明真 SQLite 兼容。

### 其余兼容面（无代码修改）

- **`sessionController`**：本包用 `list({}, signal)`、`create({workspaceId, agentPreset, sessionId})`、`rename({sessionId,title})`、`resolveAgent(sessionId)`；目标这些方法与请求/返回形状均存在（`packages/api/session-controller/src/index.ts:216-279`；`src/types.ts:247-279`）。`SessionSummary` 的 `blank/origin/cwd/projections.values.agentPreset` 在本包 `state-route.ts:97-130` 和归档判断中仍成立。目标移除了旧 unary `search` / `page`，本包未调用；新增 `sessionSearch` 的 stream 接口也不强制本包接入。`sessionController.create` 的 cwd 改取 Workspace 环境主目录已在 P1-2 记录。
- **`workspaceRegistry`**：`create(path,title)` 仍收同一对参数，归档集合与 `archiveSession/unarchiveSession/pinSession/archivedSessionIds/pinnedSessionIds` 都在；本包只用 `ws.id/title/sessionIds` 与 `delete`，不读已删除的 `path/status()`。归档集合的目标 `Workspace.path` 迁移保留现有成员与顺序。生产源码无需改；测试改法见 P0-3。
- **`schedule`**：本包只创建/重定向 `target.kind='session'` 的日程（`src/host/schedule-helpers.ts:103-141`），并列出/显示其他 target 只做 `kind==='session'` 分支（`state-route.ts:149-189`）。目标 `ScheduleCreateRequest`/`ScheduleTargetRequest` 的 session 变体未变，`ScheduleId`、`MAX_LIST_LIMIT`、`renderReminderFraming` 等值导出仍在。v3 只把 `new/new_once` 的存储目的地从 `cwd` 改为 workspace/destination，并在首次投递迁移；本包没有这类例程，现有手动 v2/v1 目标会被原生服务兼容读取。`workspace/session-stop` 在 0.4 的载荷从 `{sessionId}` 变 `{sessionIds}`，但本包不监听它（由 ScheduleService 自己消费）；本包仍监听未变的 `workspace/session-archived`。
- **subagent**：`startActivation(spec)`、`sendMessage(sender,targetId,content,{signal})`、`interrupt(id,{kind:'user'})` 签名都在；`SubagentResult.structured` 与 `outputSchema` 虽删除，但本包只读 `stopReason/output/diagnostic`（`dispatch-coordinator.ts:1262-1445`），不传 schema/不读 structured。新的 `cwd` 限制只在 experimental `exec-host-policy` 挂载时要求本地子级 cwd 等于父目录（`packages/subagent/subagent/README.md:28`）；本包固定传 `cwd: host.deskDir`（`dispatch-coordinator.ts:1244`），正常席位会话 cwd 就是 deskDir 时无害。若 P1-2 的原生改主目录或未来 remote exec host 发生，该项可能触发 `EXEC_HOST_CWD_UNSUPPORTED`，需在实机矩阵中覆盖。
- **agent 工厂/生命周期**：本包不注册 `AgentFactory`、不调 `agentLoop.create`、不用 `agentCarrier`/`parentAgentOptionsForDelegation`/`outputSchema`；只用 `ctx.agents.list/get`，目标仍有（`packages/core/agent/src/index.ts:544-552`）。事件只用 `agent/created`、`agent/disposed`、`agent/status`、`agent/pre-step`、`agent/request`；目标 `agent/request` 仍是同一 waterfall 签名，本包不听被删的 `agent/request-error`。测试使用的 `mountAgentLoopTestDependencies`/`mountAgentLoopTestHarness`/`MemorySessionDataService`/`createLiveSession` 在目标 testkit 仍导出。
- **tools registry**：`defineTool`、`agent.ctx.tools.register/restrict/getAll`、`ctx.tools.guard` 和 `tools/pre-execute` / `tools/post-execute` / `tools/execute` / `tools/result` / `tools/change` 均未改调用形态（`src/host/ifc-hooks.ts:626-680,817`；`tool-policy-hooks.ts:238-334`）。目标只是新增 `getRegistration`；本包未用被删的工具呈现方案。
- **skills provider**：`ctx.skills.registerProvider(factory)`、control.invalidate、`list/get` 的候选形状均兼容；本包的结构镜像（`src/host/skill-provider.ts:37-67`）不依赖新增字段。目标只给 `SkillLookupOptions` 增加可选 `hostIsOnlyMachine`（`packages/skill/skill/src/index.ts:114-127`）；本包忽略它，意味着未来接入多执行主机时这个本地面 provider 仍枚举本机技能，应视为未支持的边角，而不是当前默认组合的回归。
- **Cordis / timer**：仓内没有 `ctx.timer`/`inject: ['timer']`/`ctx.get('timer')`，所有超时是 Node `setTimeout`；`ctx.get` 全是 `sessionController`/`workspaceRegistry`/`schedule`/`agentPresets` 等无点号键；`ctx.on/once` 的布尔第三参全树零命中，且 `approval/request` 已使用 `{ prepend: true }`（`src/host/ifc-hooks.ts:680`）。因此 `std:timer`、点号关联键兜底、EventOptions 三项对本包都不产生改代码需求。
- **Session 事件/类型图/持久化**：目标只在 `SessionEventMap` 增加 `environment/change` 及已退役 workflow 事件，`PluginRecordMap` 模块仍是 `@deepseek-ai/dsh-session/types`，本包 `observability.ts:136-155` 声明路径正确；`appendPluginRecord`、`Session.readEvents`、`inheritedEventCount`、`SessionObservationOptions.projectionMode` 都保留。`environment/change` 本身不在本包的事件分支里，会被忽略；回滚影响见 P1-4。

## 六、测试与 Host-plane 行

- **必改**：上述 3 个 `Workspace.path` 断言（P0-3）。
- **不会因为插件注入而缺少新行**：`src/roster.ts:18-27` 与 `src/host/roster-bridge.ts:90` 注入的 `sessionController/workspaceRegistry/schedule/agents/tools` 在目标仍在；本包 Host 代码没有注入 `sessionEnvironment`、`sessionSearch` 或 `auxiliaryModel`，所以不挂它们也能激活。`src/index.ts:59` 的 `['tools','agents','systemPrompt']` 也未变。
- **为行为回归需要补的行**：`tests/host/helpers/real-web-stack.ts` 是手写平面（`:81-111`），目前没有 `sandbox-policy`、`session-environment`、`auxiliary-model`、`auxiliary-model-session-title`、`session-search-sqlite`。若要验证“0.4 默认是否开启环境写根 / 标题走哪个模型”，必须把相应行挂进这个测试平面；若按 P1-1/P1-3 选择关闭/固定，则应改为断言 shipped patch 覆盖后的组合。`tests/host/cabinet-composition.spec.ts:860-931` 的闭集清单需要按 0.4 新 active rows 做分类（该清单属组合审计材料，不在此处改写）。
- **可选的数据保真修正**：`tests/host/cabinet-routes.spec.ts:1949` 给 schedule 桩塞的是 `{ target: { kind: 'new', cwd } }`，既不是当前 `ScheduleTargetRequest` 的公开形状（应有 `create`），也不是 v3 的存储 `destination`。它在无类型桩里能跑、插件只读 `kind`，但不是好 fixture；升级时顺手改为 `{ kind: 'new', create: {} }` 更诚实。`tests/host/matter-reconcile-and-routine-rmw.spec.ts:294-303` 的 `ScheduleTarget` 仍能通过类型但用的是旧 create 形状，非必需修改。
- **建议新增**：既有 `sessionQuery` 的真 SQLite 召回、`archivedSessionIds` 回归继续保留；若采用 P1-1，增加“第二文件夹不授写、不写 environment/change”测试；若采用 P1-2 的防护，增加“主目录被改后不裂成两个 Cabinet Workspace”测试；若采用 P1-3，增加组合中标题槽为 `primary` 的断言；Gate 2 增加 `/types` 模块名检查。

## 七、交接清单（按执行顺序）

- [ ] **P0** 把 `engines.dsh` 放到同时接受 `0.4.0-rc.2` 与 `0.4.0` final、拒绝 `0.3.x`/`0.5.x` 的新窗口；同步包版本及所有版本文档/安装手册（`package.json`、两份 README、`docs/contracts/product.md`、`_dist/安装手册.md`）。不要用 runtime exemption 冒充修复。
- [ ] **P0** 将 `brain-hooks.ts` 的 `MessageSourceMap` 声明及其注释迁到 `@deepseek-ai/dsh-llm/types`；保留根模块的 `createUserMessage`/`ContextFormed` 值导入。
- [ ] **P0** 把 3 个测试的 `w.path` 断言改为 `defaultEnvironmentId` + `environments.mainDirectory()`；不要改生产代码去复刻 `path` 字段。
- [ ] **P1 决策**：默认关闭 `session-environment`（推荐）并同步合同/override 台账/闭集测试；若选择保留，则必须把“Workspace 附加文件夹 = 所有席位可写根”写入合同和威胁模型。不要本轮直接选 (c) 改 guard。
- [ ] **P1 决策**：给 `auxiliary-model-session-title` 加 `config.model: primary`（推荐）或明确接受 DeepSeek Flash 默认与计费/数据流向变化；若是前者，加组合配置断言。
- [ ] **P1 决策**：处理 Workspace v3 主目录变更导致的按路径 `create` 分裂；至少在实机清单增加该场景，不能把它当成普通 `Workspace.path` 类型迁移。
- [ ] **P1 决策**：确认本包是否对普通 `dsh web` profile 承诺禁用产品遥测。若承诺，关闭 `desktop-product-telemetry`/`product-analytics` rows；若不承诺，记录仅 `bootstrap.mjs` 默认 `DSH_TELEMETRY_DISABLED=1` 的保护边界。
- [ ] **验证**：pin 改动后真跑 `pnpm typecheck`（会覆盖 `tsconfig.test.json`）、真实 `session-query-sqlite` 召回、归档/席位轮转、例程 target session、subagent 回归、UI 的 Workspace 与标题显示；再跑全量 `pnpm check`。
- [ ] **保留不变**：`sessionQuery` 覆盖与 `first-search`、`workspaceRegistry` 会话归档/轮转、schedule session target、agent 生命周期、tools/skills、无 Cordis timer 的事实和 `appendPluginRecord` 路径。把“这些是 no-op”写进实施证据，避免被通用迁移脚本误改。
- [ ] **回滚准备**：升级前备份原生 `workspace.json`/`schedule.json`（或对应 SQLite 存储）及已有 Session 日志；升级后若发生 v3 写入，不要声称换回 0.3 包即可完整回滚。

## 八、复算命令与未决项

### 已实际执行的取证命令（节选）

```sh
git -C /Users/bowhead/deepseek-harness describe --tags --exact-match
# dsh-v0.4.0-rc.2
git -C vendor/dsh describe --tags --exact-match
# dsh-v0.3.0-rc.4

node -e "const s=require('./packages/dsh-smart-assistant/node_modules/semver'); for (const r of ['>=0.3.0-rc.4 <0.4.0-0','>=0.3.0-rc.4 <0.4.0','>=0.4.0-rc.2 <0.5.0-0']) console.log(r, s.satisfies('0.4.0-rc.2', r, {includePrerelease:true}), s.satisfies('0.4.0', r, {includePrerelease:true}))"
# 旧范围对 rc.2 为 false；>=0.4.0-rc.2 <0.5.0-0 对 rc.2/0.4.0 均为 true

rg -n "sessionQuery|sessionController|workspaceRegistry|session_recall|sessionSearch" packages/dsh-smart-assistant/src
rg -n "declare module '@deepseek-ai/dsh-llm'|MessageSourceMap" packages/dsh-smart-assistant/src tests checks
rg -n "workspaceRegistry[^\n]*\\.path|\\.defaultEnvironmentId|mainDirectory\\(" tests
rg -n "agentLoop\\.create|agentCarrier|parentAgentOptionsForDelegation|outputSchema|session/page|/client/directories|session/search" packages/dsh-smart-assistant/src tests
rg -n -U "\\.(on|once)\\([^;]{0,600}?,\\s*(true|false)\\s*\\)" packages/dsh-smart-assistant/src tests
# 上述删符号/布尔事件参扫描无命中；timer/点号键扫描亦无命中

git -C /Users/bowhead/deepseek-harness diff --stat dsh-v0.3.0-rc.4 dsh-v0.4.0-rc.2 -- packages/workspace/workspace/src packages/api/session-controller/src packages/api/workspace-controller/src packages/schedule/schedule/src packages/subagent/subagent/src packages/session-query/session-query/src packages/core/tools/src packages/core/agent/src
git -C /Users/bowhead/deepseek-harness diff dsh-v0.3.0-rc.4 dsh-v0.4.0-rc.2 -- packages/bundle/base/cordis.patch.yml packages/bundle/web-app/cordis.patch.yml
git -C /Users/bowhead/deepseek-harness show dsh-v0.4.0-rc.2:packages/session/session-environment/src/index.ts
```

### 未决与不能在此处证明的事

- **没有在目标树跑 typecheck/测试**：`vendor/dsh` 仍钉旧 tag，且本任务只允许写一份调研材料。`pnpm typecheck` 对 `tsconfig.test.json` 的实际首轮错误清单，以及 target 组合测试的完整失败集，需在实施卡移动 pin 后据实补；本页的 P0/P1 结论来自目标源码与仓内调用点交叉核对。
- **没有实机验证**：标题请求路由、会话环境写根、Workspace 主目录重排后的数据形态，需要在隔离 0.4 Web/e2e world 中验证；不要以静态类型替代。
- **待主人拍板的语义问题**：`session-environment` 是否保留、标题是否固定 primary、遥测边界、Workspace 主目录是否允许修改以及如何防护。这些不是用某条上游 API 断言能替主人决定的产品/安全取舍。
- **手册盲点已记录**：本仓 `<0.4.0-0` 比手册 `<0.4.0` 更严；LLM 类型图模块名可导致“Gate 绿但类型丢”；`session-query-sqlite` 的 `openAt` 不应被指南“不要再用于搜索”误删；Workspace v3 主目录可变与按路径 create 的组合风险、以及 v3 schedule/workspace 的旧版本回滚阻断，都不是手册的逐插件结论。
