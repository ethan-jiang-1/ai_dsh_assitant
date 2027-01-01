---
topic: DSH 0.4 client, composition and release impact for dsh-smart-assistant
intent: Repo-specific evidence for the 0.3.0-rc.4 -> 0.4.0-rc.2 migration
---

# DSH 0.4 客户端、组合与发布口径影响审计

> 核查日期：2027-01-01。范围：`dsh-smart-assistant@0.5.2` 的客户端/UI、默认组合补丁、headless overlay、测试里的组合闭集与版本/发布口径。基线 `vendor/dsh` 仍为 `dsh-v0.3.0-rc.4`（`22a53e17f6b4c380`），目标为上游 checkout 的 `dsh-v0.4.0-rc.2`（`29eacede0b60be1d`）。本材料只读；没有切换 `vendor/dsh`，也没有实跑 0.4 的 typecheck、组合测试或浏览器验证。上游结论均对照 `dsh-v0.4.0-rc.2` 的 git 对象（`git show` / `git diff`）与迁移手册；仓内结论对照本仓现状。
>
> 证据入口：上游手册 `_misc/plugin-migration-0.3.0-to-0.4.0/00-index.md` 至 `06-source-diff-audit.md`（位于上游 checkout，不在本仓）；本仓当前 pin 见 [`vendor/UPSTREAM.md`](../../../../vendor/UPSTREAM.md)（`:8–10`）。

## 结论速览

1. **本 scope 唯一的“装不上/不激活”级硬断点是 `engines.dsh`**：当前 `>=0.3.0-rc.4 <0.4.0-0` 在 `includePrerelease` 下仍拒绝 `0.4.0-rc.2`；插件声明了 `engines.dsh` 时预检只看它，整行被禁用。
2. 生产源码没有 workflow/Ralph 包 import、没有 `timer` 注入、没有 `ctx.on(..., true)`、没有 `agentLoop.create`/`agentCarrier`/`outputSchema`。**真正残留的是补丁里的死 `workflowEngine` 隔离键、headless 的死 `tool-workflow` 禁用行，以及门禁/测试里仍要求它存在的期望**。
3. 客户端主要用 `ctx.commandUi` 的 `register`/`decorate`，不直接依赖被拆出的 `client-ui-commands`/`inputTriggers` 值导出；真正的 Cordis 债务是可选桥仍用 `remote.userQuestions` 点号键（本轮有归一化兜底，下一轮移除）。
4. 标准 `base + web-app + 本插件补丁` 的静态组合相对 0.3 **新增 10 个活跃行、移除 1 个活跃行**；CUA 的两行未变且仍关闭。新增行里 `auxiliary-model*`、`session-search-sqlite`、`session-environment` 带行为/隐私后果，应先裁决，不应随升级静默接受。
5. Web 端 `product-analytics` 与 `desktop-product-telemetry` 的 `disabled` 条件从“非 Desktop 全关”改为“Desktop 或带 runtimeVersion 的 Web 打开”，构成新的 Web 遥测面；“仅是 JS 表达式禁用”意味着当前闭集雷达不会替我们抓住它。

---

## P0 · 安装与激活硬断点

### P0-1 `engines.dsh` 必须同时跨过 `0.4.0-rc.2` 与 `<0.4.0-0` 的语义坑

- 现行声明在 [`packages/dsh-smart-assistant/package.json`](../../../../packages/dsh-smart-assistant/package.json)（`:18`）：`"dsh": ">=0.3.0-rc.4 <0.4.0-0"`。
- 实测：`semver.satisfies('0.4.0-rc.2', '>=0.3.0-rc.4 <0.4.0-0', { includePrerelease: true }) === false`；`0.4.0` final 同样为 false。0.4 预检的判定源码是 `packages/boot/app-boot/src/plugin-compatibility.ts`（`semver.satisfies(..., { includePrerelease: true })`；插件有自己的 `engines.dsh` 时 peer 全部忽略），因此这不是警告，是该插件行被预检禁用。
- 必须改为能接受目标 RC 与后续 final/rc 的新窗口（例如 `>=0.4.0-rc.2 <0.5.0-0`，与本轮 migration plan 的断代口径一致），并在同一变更里处理包版本断代：`Gate 6a` 还要求根与包 `package.json` 的 `version` 相等，且 `engines.dsh` 满足 pin 的 tag 版本（[`checks/gates/vendor-release.ts`](../../../../checks/gates/vendor-release.ts) 的 `plugin-engines-dsh` 段，约 `:180–233`）。根 `package.json` 没有 `engines.dsh`，不要凭空补；只改包 manifest 的 DSH 范围。
- 这项不依赖客户端代码，是升级第一优先；先过预检再谈 UI。

---

## P1 · 升级后必须同步的客户端/组合债务

### P1-1 Cordis 关联键：`remote.userQuestions` → `remote:userQuestions`

本仓唯一命中旧点号键的服务读取面（属性访问 `ctx.remote.userQuestions` 不受影响，继续保留）：

| 位置 | 现状 | 需要做的事 |
|---|---|---|
| [`src/client/index.ts`](../../../../packages/dsh-smart-assistant/src/client/index.ts)（`:41–47`、`:105`） | `registerOptionalBridge(ctx, 'remote.userQuestions')`，`ctx.inject([name])`、`scope.get(name)`、`scope.remote?.userQuestions` | 桥名改用 `remote:userQuestions`；类型 union 同步。不是把属性访问改名 |
| [`src/client/contract/runtime.ts`](../../../../packages/dsh-smart-assistant/src/client/contract/runtime.ts)（`:41–51`） | `OptionalServiceMap['remote.userQuestions']`；`readOptionalService` 对含 `.` 的名字直接 return undefined | key 改 colon；若保留避免未知服务直读的防御，按 colon 语义调整判断/文档 |
| [`src/client/conversation/matter-cards.tsx`](../../../../packages/dsh-smart-assistant/src/client/conversation/matter-cards.tsx)（`:181–183`） | 先读 `'remote.userQuestions'`，再回退 `'remote'` 属性 | 首选名改 `remote:userQuestions`，`ctx.remote.userQuestions` 属性回退可保留 |
| 测试 | `tests/client/slot-runtime-integration.spec.ts`（`:502`、`:616`）手工 `provide('remote.userQuestions', ...)`；`tests/client/cabinet-ui-slots.spec.ts`（`:3610–3623`）用点号 key 测 optional map；`tests/host/cabinet-composition.spec.ts`（`:568`）断言扫描器抓到点号服务 | 统一提供/读取/断言 colon key；闭集扫描正则目前是 `[a-zA-Z0-9_.]+`，**不含冒号**，需扩成 `[a-zA-Z0-9_.:]+`，否则会把迁移后的服务漏扫 |

上游依据：`packages/client/ui-user-questions/src/client/index.ts` 在 0.3 与 0.4 都 `inject = [..., 'remote:userQuestions', ...]`（0.4 版本），属性仍是 `ctx.remote.userQuestions`；0.4 的 `packages/test-support/client-runtime/src/remote.ts` 也把测试 double 的命名空间提供改成 `remote:<name>`。本轮 vendored cordis 仍会把点号静默归一化为冒号，所以现状“还能跑”；但这是临时兼容层。既然本轮已决定跨 minor 断代、不支持 0.3，直接迁 colon 即可；若临时想兼容两侧，可同时注册两种 key 并以 colon 为主，但这会把债务留到下一轮。

### P1-2 删除已不存在的 workflow 行，别删除本仓自己的 workflow 路由

上游 0.4 的默认组合变化：

- `packages/bundle/base/cordis.patch.yml` 删除了 `workflow-ptc`、`tool-workflow` 两行；`packages/bundle/web-app/cordis.patch.yml` 删除了顶层的两条 `disabled: true` 覆盖以及 `ui-workflow-run` 插入行。CUA 补丁 `packages/bundle/web-app/cua.patch.yml` 与 0.3 完全相同。
- 因此 `ui-workflow-run` 从闭集活跃行消失；`workflow-ptc`/`tool-workflow` 从“被禁用”变成“根本不存在”，两者都不再需要任何覆盖。

本仓必改：

1. [`headless.patch.yml`](../../../../packages/dsh-smart-assistant/headless.patch.yml)（`:63`）删除 `- id: tool-workflow` 整块。
2. [`src/core/ifc/tool-catalog.ts`](../../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts)（`:804–818`）的 `HEADLESS_CODING_ROWS` 删除 `'tool-workflow'`；[`src/host/headless-guard.ts`](../../../../packages/dsh-smart-assistant/src/host/headless-guard.ts)（`:44`）的 `HEADLESS_CODING_PACKAGES` 我建议一并删除死包名（它不是门禁强制项，但已无对应包）。
3. 依赖该 SSOT 的测试/门禁：`tests/host/cabinet-composition.spec.ts` 的 `EXPECTED_HEADLESS_CODING_ROWS`（`:60–74`）删除 `'tool-workflow'`；`tests/composition/v2-bundle.spec.ts`（`:154`）删除同项。`checks/gates/composition.ts` 的 `Gate 8` 自动跟随 `HEADLESS_CODING_ROWS`，无需把 `tool-workflow` 留在常量里。
4. `tests/checks/v2-gates.test.ts`（`:2134`、`:2179`）的 headless parity 文本 fixture 也写死了 `tool-workflow`。它未必在删常量后立即变红，但会让 fixture 与真实 overlay 脱节，应一并删，避免假绿。
5. 该行的运行时语义要说清：0.4 `app-boot` 对“目标行不存在的 patch”是**每条警告后跳过**，`headless.patch.yml` 里多一条死行不会直接让 Headless 起不来；但本仓的 [`checks/gates/composition.ts`](../../../../checks/gates/composition.ts)（`:455`）会明确报 `headless overlay: override id "tool-workflow" does not exist in vendor/dsh bundles`，组合测试里“每个 id 仍存在于 vendor plane”的断言（[`tests/host/cabinet-composition.spec.ts`](../../../../tests/host/cabinet-composition.spec.ts) `:476–493`）也会失败。它属于**验证/发布阻断**，不是安装阻断。
6. 保留防御纵深：[`tool-catalog.ts`](../../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts)（`:498–514`、`:771`、`:792`）里的 `workflow`/`run_workflow` deny 与 `'dsh-tool-workflow'` 禁止 slug 建议保留——它们是对“未知来源仍提供同名工具”的拒绝规则，不会因为上游删包而制造能力；但 `availabilityRule` 中“tool-workflow disabled”措辞会变成历史语义，可在收口时改成“removed upstream / not mounted”，并重生成 atlas。`src/host/routes/workflow-routes.ts` 是 cabinet 自己的事项/编排路由，**不是 DSH workflow 功能，勿删**。
7. `packages/dsh-smart-assistant/patches/cabinet-core.patch.yml`（`:92`、`:175`、`:251`）三处 `isolate: workflowEngine: true` 是死隔离键。0.4 的 `vendor/loader` 只校验 isolate 值为 `true|string`，不要求服务存在；`ctx.isolate(name)` 也只是建立 scope 标签。因此它不会阻止启动，属于 P2 清理项，见下。

### P1-3 真实 Web 闭集雷达必须一次补齐 10 个新活跃行

我用当前仓的 `@deepseek-ai/dsh-app-boot` 的 `composeEntries(loadOverlayPatches(...))` 对 `0.4 base + 0.4 web-app（含 cua/presets 补丁）+ 本插件现有两份 patch` 做了静态组合，再与同样口径的 0.3 组合做集合差：

- **新增活跃（必须审查并加入 allowlist）**：`auxiliary-model`、`auxiliary-model-auto-review`、`auxiliary-model-session-title`、`auxiliary-model-timeline-report`、`auxiliary-model-translation`、`client-commands`、`input-trigger`、`session-environment`、`session-search-sqlite`、`ui-code-viewer`。
- **移除活跃**：`ui-workflow-run`。
- **不再被禁用（行本身删除）**：`tool-workflow`、`workflow-ptc`。
- 该口径下**没有其他新增禁用行**；`mustDisable` 清单里现有 id 全部仍存在。

落点：[`tests/host/cabinet-composition.spec.ts`](../../../../tests/host/cabinet-composition.spec.ts)（`:887–933`）的 `reviewedActiveIds` 是闭集；不补这 10 个，测试会以 `untriaged upstream active rows` 变红。该测试的注释仍写“0.3.0”，应同步改 0.4。`ui-workflow-run` 已不存在，可从 allowlist 删掉（保留也不会导致测试失败，但属于死清单）。

**一个重要盲区**：该雷达以 `composed.filter(e => e.disabled !== true ...)` 判定活跃，**不会求值 `disabled: !!js ...`**。`product-analytics`、`desktop-product-telemetry` 在 0.3 和 0.4 的静态对象里都被算作“活跃”，所以即便升级后 Web 真的开始发送产品分析，这个测试也看不出来。不要用该测试的通过当作“没有新增 Web 遥测”的证据（见“决策点”D2）。

---

## P2 · 无需为此改生产行为，但应排掉的表面

### P2-1 `workflowEngine` 死隔离键

- [`cabinet-core.patch.yml`](../../../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) 三个 tier 的 `delegation` group 各有一处 `isolate: { workflowEngine: true }`。0.4 已删除 `ctx.workflowEngine`。上游同版把 web-app 预设里的 delegation group 整个拆平（不再有该 isolate）。
- Loader 校验不支持“未知 isolate 服务”报错；删与不删都不影响 boot。建议删键即可，不必重构 group；改后跑组合测试，确认 `tool-subagent` 仍按组注册。此变更非本轮可运行性的前置条件。

### P2-2 客户端组合拆分：本仓生产零改动，但依赖关系要说清

- 0.4 的 `ui-commands` 从新包 `@deepseek-ai/dsh-client-commands` 取 `ctx.commandUi` 定义，`ui-input-trigger` 的词法/候选菜单与提供 `inputTriggers` 的 `client-input-trigger` 拆开；标准 `web-app` 自带 `input-trigger`、`ui-input-trigger`、`client-commands`、`ui-commands` 四行。
- 本仓只在 [`composer-controls.tsx`](../../../../packages/dsh-smart-assistant/src/client/conversation/composer-controls.tsx)（`:397–403`）经 `ctx.inject(['commandUi'])` 使用服务，不 import 旧 `ui-commands` 或 `input-trigger` 的 provider 值；`CommandUiContract` 是本地手写镜像（[`contracts.ts`](../../../../packages/dsh-smart-assistant/src/client/contract/contracts.ts) `:104–109`），方法仍是 `register`/`decorate`/`dismiss`。0.4 服务定义仍是这三个方法，外加 `popupFor`；本仓从不调用 `popupFor`，因此“`popupFor` 只留 `dismiss()`”的收窄不命中。
- 结论：**标准 Web profile 不需要为拆包改本插件或补行**。只有自建最小 Web 组合（不挂标准 web-app）才必须补两对行；本仓 `headless` 不加载浏览器客户端，不受此影响。若未来做浏览器端最小组合测试，测试画面里必须显式挂这两对。

### P2-3 UI 槽、CSS、滚动与预览面

- 静态扫描本仓客户端未使用 `--dsh-chat-content-width`、`--dsh-composer-card-max-width`；因此 0.4 “转录内插件内容不再继承 Conversation 两个宽度变量”的迁移项（`transcript-width-variables`）本仓无代码命中。仍应实机重点看 `conversation.chat.turnTail`、`conversation.chat.assistant-actions` 里自绘卡片在拖宽后的布局。
- 未使用 `data-conversation-composer-overlay`、`scrollMark`、`newFilePreview`、`ChatSnapshot.legacy`、`team-menu-default`；`ui-sidebar-documentpreview` 的 `newFilePreview` 移除与 Chat 活动数字隐藏不命中本仓。
- 本仓注册的槽名在 0.4 仍全部由同一批上游包声明（逐个核对）：`conversation.view`、`conversation.chat.turnTail`、`conversation.chat.assistant-actions`、`conversation.composer`、`conversation.input.dock`、`conversation.input.left`、`conversation.hero.brand.mark/options`、`conversation.session.header.actions/utilities`、`sidebar.brand.mark/name`、`sidebar.workspaces`、`sidebar.footer.action`、`sidebar.session.row.leading/hover`、`sidebar.workspaces.session.menu.item`、`sidebar.right.pane.tab(.title)`、`sidebar.right.tab.guide`、`main`、`shell.overlay`、`tool.call.toolview`、`deliverables.file.actions`、`settings.general.group.display.item`。`conversation.composer` 与 `conversation.input.left` 的 chain/keyed 契约在两边一致。
- CSS 全局净化依赖的私有 DOM 钩子（`data-conversation-content`、`data-conversation-scroll`、`data-composer-seat/card/dock/input`、`data-turn-tail`、`data-clock`、`data-slot`、`data-content-phase`、`data-window-drag`、`data-shell-leading`、`data-sidebar-collapsed`、`data-platform` 等）在 0.4 源码里仍存在；本仓使用的 `--dsw-*` 与 `--dsh-*` token 也仍被定义。**源码存在不等于布局等价**：0.4 的 ui-chat/ui-sidebar ui-session-panel 有较大 DOM/CSS 重排，本仓 theme-surface.css 的选择器是按旧 DOM 形状写的，必须靠真实浏览器截图/e2e 复核，不能只靠字符串检索。此项标记为未验证。
- `ui-session-panel` 行在 0.4 仍存在；本仓 [`executive-shell.patch.yml`](../../../../packages/dsh-smart-assistant/patches/executive-shell.patch.yml)（`:81`）继续整行禁用。它 0.4 新增 Environment/Folders 区与 sessionPanelActivities，不会穿透被禁用的行。`ui-cua`/`cua-runtime` 仍由 cua.patch 插入且被本仓禁用，CUA 三篇 0.4 行为变化（系统键鼠请求默认放开、helper prebuilt）只存在于这个仍关闭的组里；没有新的 cua 顶层行要加进红名单。
- 新 `ui-code-viewer` 行是只读 CodeMirror code viewer Factory（`code.viewer`），本仓没有旧 `newFilePreview` 配置；它不单独产生必须隐藏的开发者 chrome，建议保留活跃并进闭集 allowlist。`ui-session-panel` 仍是 `disabled`，不要因它的新 UI 改变本仓红名单。

### P2-4 客户端测试与服务结构

- `ctx` 客户端 `inject` 的 7 个硬服务名（`slots`、`sidebarRightTabs`、`sidebarRight`、`uiWorkspace`、`layout`、`locale`、`theme`）在 0.4 仍由同一批包提供；`commandUi`、`modelDirectories` 也仍在。宿主侧 `sessionReferenceResolver`、`agentPresets`、`commands`、`connection`、`schedule`、`sessionQuery`、`workspaceRegistry` 同样存在。无需改名，但 `remote:userQuestions` 见 P1-1。
- 0.4 的 `packages/test-support/client-runtime` 把测试 remote namespace 从 `remote.<name>` 改成 `remote:<name>`，并改动了 sessions/workspaces 的测试 double。本仓 `tests/client/slot-runtime-integration.spec.ts` 手工提供点号服务、`tests/client/helpers/dsh-client-contract-harness.ts` 用 `runtime.ctx.provide`；这些测试装置在升级 vendor 后需要一起转到 colon，并复跑 client 套件。`HOST_PLANE`/headless 测试的包名（`dsh-user-approval`、`dsh-subagent`、`dsh-mcp-resources` 等）在 0.4 tag 中均仍存在，没发现包改名断点。
- `cabinet-roster` 的注入名 `workspaceRegistry`/`schedule`/`sessionController`/`agents`/`tools` 未变；但 workspace 存储域 v3 的真实行为（`Workspace.path` 已删、`workspaceRegistry.create` 仍接受路径字符串、`archivedSessionIds`/`archiveSession`/`unarchiveSession`/`pinSession` 仍在）需要 typecheck + 真实栈实证。本仓只用 `ws.id` 与 `workspaceId`，静态上未见旧 `.path` 读取，这是**未跑实机**的结论。

---

## 新默认行与必须先拍的决策

### 行清单与影响

| 新活跃行（0.4） | 来源 | 0.4 行为 | 是否需要动作 |
|---|---|---|---|
| `auxiliary-model`、`auxiliary-model-session-title`、`auxiliary-model-timeline-report`、`auxiliary-model-translation`、`auxiliary-model-auto-review` | base | 标题/时间线/翻译/自动审阅共享辅助模型；标题与翻译默认优先登录账号的 DeepSeek Flash，再到 API key、最后主模型 | 技术上升级不需要改；**隐私/计费需显式裁决**（D1） |
| `session-search-sqlite` | base（`warmup: false`）+ web-app（`warmup: true`） | 新增 `ctx.sessionSearch`；本地缓存中建立标题/用户提示/助手回复/thinking/tool-call 的搜索副本；Web 侧栏内容搜索启用；即使 `warmup: false`，代码仍订阅 `session/event` 并在有新事件时后台切片索引 | 需要决定是否保留（D3） |
| `session-environment` | base | 每 Session 首轮记录 workspace environment id，按 environment 目录授予额外可写 root 并把目录列进模型上下文；缺省无其他目录 | 需要决定是否保留（D4） |
| `input-trigger`、`client-commands` | web-app | 提供输入触发/命令服务定义；标准组合已自带 | 保留；本仓 `commandUi` 依赖它们（自定义最小组合例外） |
| `ui-code-viewer` | web-app | 只读代码查看 Factory，供文档预览等复用 | 保留；无独立 chrome，纳入闭集 |

此外，`desktop-product-telemetry`、`product-analytics` 的 id 没变，但 `disabled` 的 JS 条件变了（D2）。`session-query-sqlite` 仍是本仓 `session_recall`/knowledge 链的依赖，**不能因为新 `session-search-sqlite` 出现就删本仓对 `session-query-sqlite` 的 `path`/`openAt: first-search` 覆盖**；两条索引是不同服务、不同默认文件位置，本仓旧路径命名里的 `session-search.db` 容易混淆但不是新索引的默认路径。

### D1（建议优先裁决）· 辅助模型默认会把会话内容交给 DeepSeek

上游 `docs/upgrade-guide/v0.4.0-alpha.1/auxiliary-models/guide.md` 与 `packages/llm/auxiliary-model/README.md` 明确：标题、时间线、翻译现在默认优先 `deepseek-account` → `deepseek-official` → 主模型；**即便是标题请求也可能携带待写 session 事件和环境细节**；当辅助模型与主模型 provider 不同，`session-log-deepseek` 的日志上传开关仍会作用，要禁止额外上传需把该行 `config.enabled` 设为 `false`。而本仓：
- 没有配置任何辅助模型或 translator/timeline 行；`session-log-deepseek` 没有被覆盖，base 默认 `enabled: true`（其 README 注明默认 `true`，且 Web 无用户可见关闭入口）。
- cabinet 的 `cabinet-sealed` 是“物理断外网”档，这一层只限制该 seat 的工具；标题生成是 Host 全局侧活动，**会绕过该 tier 的工具围栏**。主模型若是本地/其他 provider，标题请求仍可能去 DeepSeek。
- `bootstrap.mjs` 默认 `DSH_TELEMETRY_DISABLED=1`（[`bootstrap.mjs`](../../../../packages/dsh-smart-assistant/bootstrap.mjs) `:856`）只关遥测，不等于关 session-log 上传；README 推荐的 `dsh --profile assistant --port 0` 路径也不会自动设置该 env。

建议（不由本材料静默实施）：要么把 `auxiliary-model-session-title`（以及 timeline/translation 若存在）等偏好行的 `config.model` 设为 `primary`，保持“标题只用当前主模型”；要么明确接受新的 DeepSeek 流并告知用户。同时单独决定是否 `session-log-deepseek.enabled: false`。任何新裸 `- id:` 覆盖都必须登记到 `docs/contracts/product.md` 台账，否则 Gate 8 的 override-ledger 检查会报错（[`checks/gates/composition.ts`](../../../../checks/gates/composition.ts) `:341–359`）。

### D2 · Web 产品分析变成默认开启，闭集测试抓不到

- 0.3：web-app 的 `product-analytics` 与 `desktop-product-telemetry` 都是 `disabled: name !== 'desktop'`，Web 恒关。
- 0.4：改为 `disabled: name !== 'desktop' && (name !== 'web' || !runtimeVersion)`，且 `apps/cli/src/profile-boot.ts` 会给 Web 的 `profileContext` 传 `runtimeVersion`，所以 **Web 默认挂载**。产品分析 README 明说 `product-analytics` 的 `enabled` 默认 `true`、**没有用户可见控制**；`DSH_TELEMETRY_MODE` 默认含 `PRODUCT`，只有非空 `DSH_TELEMETRY_DISABLED` 才能整组关闭。事件可含 Session/message id、模型、预设、插件名与设备快照，README 称不含 prompt/response/密钥，但仍是新增的 Host→分析端点数据流。
- 本仓当前只在 `cabinet-core.patch.yml` 关闭 `message-feedback` 等反馈链；没有关闭 `product-analytics`/`desktop-product-telemetry`。`tools/dev/env.sh`、`tools/dev/dsh.ts`、`bootstrap.mjs` 设 `DSH_TELEMETRY_DISABLED=1` 只覆盖开发/引导路径，不覆盖普通 `dsh` 启动。
- 决策：若维持“默认不外传”的产品姿态，应在 `cabinet-core.patch.yml` 增加这两行的 `disabled: true`，并登记台账、加闭集 `mustDisable` 断言；若要保留 DSH 产品分析，则明确接受并记录。**不要依赖已存在的 `product-analytics`/`desktop-product-telemetry` 在 allowlist 中就当已审过**。

### D3 · 新会话搜索索引的本地数据副本

`packages/session-search/session-search-sqlite/README.md` 声明索引默认位于 `<DSH home>/cache/session-search/`，包含会话文本的可搜索副本；`src/index.ts` 在 `session/event` 上 `source.observe`，`onPending` 调 `background()`，因此不是“只有 Web 才会本地索引”。Web 只是额外在启动后 warmup 历史。本仓已有 `/cache/cabinet/session-search.db` 是旧 `session-query-sqlite` 的索引，这两个文件是不同索引。决策选项：
1. 保留：接受本地多一份敏感文本、后台 CPU 与缓存体量，换取 Web 侧栏内容搜索。
2. 用裸行 `disabled: true` 关闭 `session-search-sqlite`：侧栏退回元数据搜索；本仓 `session_recall` 走的 `sessionQuery` 不受影响，但需接受 DSH Web 搜索功能降级。不要动 `session-query-sqlite` 覆盖。

### D4 · session-environment 给 workspace 额外目录自动放行写入

`packages/session/session-environment/README.md` 说明：Session 首轮会记录 workspace 的 default environment，把该 environment 的其他目录注册为 `sandboxPolicy` 的 writable root，并在模型上下文列目录；0.4 的新 Workspace UI 允许用户给一个 workspace 增加多个 folder。本仓桌面/席位 workspace 是由 `workspaceRegistry.create(deskDir, ...)` 建出的（见 `matter-coordinator.ts` / `seat-lifecycle.ts`），一旦用户经原生 Workspace 编辑或导入把别的目录加入这个 environment，**三档（包括 sealed）里的 session 都会在后续 turn 得到对这些目录的写权限和模型可见性**。本仓自己的 tier/授权 gate 是否会在工具层再挡住，需要真实栈验证。这是新的隔离面：
- 保留：接受“workspace 文件夹 = 用户授权目录”，并验证 cabinet 的 tool-policy/IFC 硬围栏仍覆盖；
- 关闭 `session-environment`：回到会话只用主目录语义，用户加 folder 不会自动授权；但会偏离 DSH Workspace v3 功能，并在旧 session 回退时少一份新事件。

它还声明新持久化事件 `environment/change`；0.4 的 persistence-change 记录和手册都提示旧进程会拒绝包含新事件的 Session。升级后共享同一 Session 存储的进程要一起升；回滚 0.3 前须备份/停止。这是**行为与存储单向性**问题，不是纯客户端问题，但本 scope 的新默认行会触发它。

### D5 · CUA 与会话面板继续按旧决定关闭

本仓已有明确红线：`cua-runtime`/`ui-cua` 关，`ui-session-panel` 关。0.4 的 cua.patch 没变，session panel 行仍在；0.4 只在其内部新增系统输入默认放开/新 session-panel 活动。**本轮不应借升级重新打开**。如果以后恢复 CUA，必须先重审“系统键鼠请求默认放开”与 prebuilt helper 的授权含义；如果恢复 `ui-session-panel`，要接受新增 Environment 区把 workspace folders 暴露在面板里。

---

## 版本与文档 inventory（仅活文件）

> 原则：升级边界只改当前态文件；历史 ADR/归档不追改。闭集与生成物不要手改，改生成源后重建。

| 文件 | 现在的声明 | 升级时需要 |
|---|---|---|
| [`packages/dsh-smart-assistant/package.json`](../../../../packages/dsh-smart-assistant/package.json) | `version: 0.5.2`（`:3`）；`engines.dsh: ">=0.3.0-rc.4 <0.4.0-0"`（`:18`） | 包版本断代（计划口径 `0.6.0`）与新 DSH 范围；保持 `engines.dsh` 可满足 0.4.0-rc.2/final、不满足 0.3 |
| [`package.json`](../../../../package.json) | `version: 0.5.2`；无 `engines.dsh` | 与包版本同步；Gate 6a 要求两者 equal |
| [`AGENTS.md`](../../../../AGENTS.md) | `:8` 写 `dsh-smart-assistant（0.5.2）` | 改包版本描述 |
| [`README.md`](../../../../README.md) | 徽章 `:12`（DSH 范围）、`:13`（0.5.2）；范围表 `:112`；tarball 名 `:116`、`:120`、`:126`、`:133`、`:141`；范围复核 `:192` | 全部替换为新版本/新范围/tarball 名 |
| [`packages/dsh-smart-assistant/README.md`](../../../../packages/dsh-smart-assistant/README.md) | 版本要求 `:14`；升级说明 `:59` 仍写 `>=0.3.0-rc.4 <0.4.0-0` 与 `0.5.2` | 新范围、新包版本；安装步骤中的 tarball 名 `:23` 同步 |
| [`docs/contracts/product.md`](../../../../docs/contracts/product.md) | `:36` 写分发包 `0.5.2` 与旧 DSH 范围 | 版本/范围同步；若新增裸 override，必须在 vendor override 台账加对应行（Gate 8 逐条比对） |
| [`docs/architecture.md`](../../../../docs/architecture.md) | `:9` 包版本（0.5.2）；`:70` vendor pin `dsh-v0.3.0-rc.4` | 两处同步；`pin` 的权威表仍是 `vendor/UPSTREAM.md` |
| [`vendor/UPSTREAM.md`](../../../../vendor/UPSTREAM.md) | tag/SHA/提交时间 `:8–10`，仍为 rc.4 | `pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync` 自动改这三行；人工复核“升 pin 复核要点”的 5 条护栏是否需补 0.4 项。不要手改 `vendor/dsh` 内容 |
| [`packages/dsh-smart-assistant/release-verification.json`](../../../../packages/dsh-smart-assistant/release-verification.json) | `:10` 目前只有到 `0.3.0-rc.4: verified` | 0.4 typecheck 真通过后由 sync-dsh 记录 `0.4.0-rc.2: verified`；Gate 6a 要求当前 pin 出现在该表的 key 中 |
| [`tools/release/export-dist.ts`](../../../../tools/release/export-dist.ts) | `:256–262` 硬编码“接受 0.3.0、拒绝 0.4.0”，升级后必红；`:378` 的安装手册模板仍列 `tool-workflow`；`:278` 的验证基线从 vendor tag 生成 | 至少改为接受当前 pin/0.4、拒绝 0.3/0.5；删 `tool-workflow`；重跑 export 后再核对生成手册 |
| [`tools/maintenance/sync-dsh.ts`](../../../../tools/maintenance/sync-dsh.ts) `:5`；[`checks/release/compat-matrix.ts`](../../../../checks/release/compat-matrix.ts) `:5` | 用法示例写 `dsh-v0.3.0-rc.4` / `--version 0.3.0-rc.4` | 注释示例改成 0.4 目标；不是运行时门禁，但属活文档 |
| [`docs/reference/customization-atlas.generated.md`](../../../../docs/reference/customization-atlas.generated.md) | `:89` 由 headless 文件生成的禁用节点数（14，含 `tool-workflow`）；`:51`、`:56`、`:64–65` 仍有 workflow 工具/禁止 slug 的生成行 | **不要手改**。删 headless/工具目录源后由 `pnpm docs:atlas` 重建；若保留 workflow 防御条目，则这些行可继续存在，但数量与文案以生成器为准 |
| [`_dist/安装手册.md`](../../../../_dist/安装手册.md) 等 | 现有生成物仍是 0.5.0：版本 `:5`、DSH 基线 `:11`、兼容范围 `:12`、tarball/升级说明 `:41`、`:50`、`:57`、`:94`，headless 清单一仍在手册 `:111`；`_dist/README.md` 无版本 | `_dist` 是 gitignore 的导出产物；不要手改或提交。改好 generator/版本后重跑 `pnpm export-dist`，再 `pnpm dist-freshness`；旧 0.5.0 tarball 不是新版本发布物 |

**明确不改的历史/生成源**：`notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md` 等旧迁移 ADR 是 0.3 的决策记录；`_backlog/_archive/**`、`notes/rejected/**`、git 旧 tag/提交是历史，不应为了 0.4 批量改。`docs/README.md` 只说“发行版本看 package.json/engines.dsh”，无需改。`tests/**` 中仅作为 fixture 的 `0.3.0`/`0.5.0` 字符串和旧 tarball 名（如 `bootstrap-and-release.test.ts`、`dist-freshness.test.ts` 的临时 JSON）不是活版本声明，不要机械替换。

---

## 未决与实机待证（不在本材料内假装已做）

1. **未跑 0.4 build/typecheck/组合**：`vendor/dsh` 仍 0.3，本材料只做静态对照。升级 pin 后必须跑 `pnpm build && pnpm typecheck && pnpm test && pnpm verify`；闭集雷达、headless real base composition、`dsh --dump-config` 是首批要看的。
2. **闭集雷达只按静态 `disabled === true` 过滤**：D2 的两行需要人/新断言显式裁决；同理“新增活跃 10 行”只是 0.4 与 0.3 的静态集合差，不含运行时 JS 条件带来的行为变化。
3. **HOST_PLANE 的包名全部仍在**（已静态核对 HOST_PLANE 与 companion 两个 fixture 的包名），但真实 `base + headless` 组合现在会多挂 `auxiliary-model*`、`session-search-sqlite`、`session-environment`，其启动依赖与失败模式没有实跑；若 Headless 测试在升级后挂在新增 base 行，应先补真实组合证据，不要直接把新行塞进 reduced `HOST_PLANE`。
4. **DOM/CSS 只做了字符串级复核**：选择器命中不代表布局不变。需真实 Web 会话截图/e2e 看 composer controls、turnTail/assistant-actions、reader tab、Matter cards、侧栏 brand/workspace 与宽窄屏；`data-sidebar-collapsed` 等私有钩子在 0.4 的 DOM 结构已经变化。
5. **隐私/隔离决策未定**：D1（辅助模型/深上传）、D2（Web 产品分析）、D3（本地搜索索引）、D4（session-environment 自动放行多目录写入）。这些都应作为显式决策记录，不能以“升级后测试绿”代替。
6. **发布口径未真验**：`release-verification.json` 的 `0.4.0-rc.2: verified` 只能在 typecheck 与真宿主安装都通过后写；`_dist` 应在 generator 更新后重生，禁止把现存的 0.5.0 产物当 0.6.0 发布。
