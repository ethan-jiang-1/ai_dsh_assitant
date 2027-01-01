# Agent Note: 升级 DSH 0.3.0 架构边界、测试基线与分发版本 0.4.0

Status: implemented

## Problem

将本仓钉住的上游 `vendor/dsh` 从 `dsh-v0.2.2-rc.5` 升级到 `dsh-v0.3.0` 线（当前钉 `dsh-v0.3.0-rc.4`）时，上游把若干隐式契约变成了显式行为，并在默认组合里加入了新的能力面：

1. **宿主与运行期身份契约**：Cordis 4.2 / DSH 0.3.0 移除了 `ctx.root`，只保留 `ctx[Context.root]` 符号；读取 `ctx.root` 会直接抛 `cannot get property "root" without inject`。本仓客户端可选服务桥与宿主诊断命令都依赖根上下文。
2. **工具注册表根化与 `tools.restrict()` 语义变化**：`ctx.tools.schemas()` 被移除，改为 `getAll(scope?)`；`restrict({ allow })` 只接受 inherited 名称，错误文本从 `unknown global tool` 改为 `unknown inherited tool`。本仓用静态三档兜底列表过滤未知名称，失败时进入 fail-closed 锁定，因此错误文本漂移会表现成「所有继承工具消失」而非单点报错。
3. **会话存储拆包与事件发布**：`Session`、`appendPluginRecord`、`SessionStore` 迁到 `@deepseek-ai/dsh-session-store`；`dsh-session` 只剩类型与 ID 值。`createDetachedSession` 不再发布 `session/event`，依赖重入发布路径的测试需要真实 `SessionStore` 的 live Session。
4. **客户端运行时与首次进入面**：React 19 由 `@deepseek-ai/dsh-client-ui-react` 行通过模块表提供，`ui-primitives` 的客户端入口移到 `/client`，动态 bundle 可拆出 `client.*.js` chunk；Web 首次启动新增阻塞式预览说明（`WelcomeNotice`），它把 `#root` 暂时设为 `inert`，并读取 `settings/describe` 里 `ui-settings-general` 的 `welcomeNoticeVersion` 确认值。测试 fixture 仍是 0.2.2 的 `namespace`/`values` 形状，导致该弹窗出现、页面点击失效。
5. **默认组合的新面与行迁移**：`dsh-web-app` 默认带入 Computer Use 的 `cua.patch.yml`；`agent-preset-registry` 在 base 已存在（`disabled: true`，由 headless 启用），Headless overlay 再 insert 会形成重复 id；`tool-working-directory`、`ui-settings-plugins`、`ui-settings-plugin-inventory` 等行退场；`SessionData` 需要 `session-data-persisted` 行；`dsh-deepseek-api-key` 需要 `deepseekAuth` 服务。
6. **运行期下限抬升**：DSH 0.3.0 要求 Node `^24.22.3 || >=26.13.1`，旧 `engines.dsh` / `engines.node` 会让插件在启动预检被直接禁用。

## Decision

1. **断代升 `0.4.0`**：根与包 `package.json` 同步升到 `0.4.0`，`engines.dsh` 设为 `>=0.3.0-rc.4 <0.4.0-0`，`engines.node` 设为 `^24.22.3 || >=26.13.1`；不保留 0.2.2 双版本分支。
2. **根上下文只经符号读取**：客户端可选服务桥（`src/client/contract/runtime.ts`）与宿主诊断命令（`src/host/diagnostics-command.ts`）都改读 `ctx[Context.root]`；客户端测试 mock 仍可提供普通 `root` 字段作结构兜底。`ClientContext.root` 降为可选，不再把根字段当作必填字段。
3. **工具白名单适配新错误语义**：`tool-policy-hooks.ts` 同时识别 `unknown global tool` 与 `unknown inherited tool` 两种错误文本，先剔除未知名称再重试，保留失败时的 fail-closed 锁定；`getAll()` 取代 `schemas()`。测试侧补齐 HOST_PLANE 需要的 `tool-registry-native`、`session-store` 与 `session-data-persisted` 行。
4. **Headless overlay 用配置覆盖而非重复 insert**：`headless.patch.yml` 删除 `agent-preset-registry` 的 insert，改为对既有行做 `default: cabinet-general` 配置覆盖；同时显式设置 `tool-fs.applyPatch: false`。由于 0.3.0 的 base 已有该注册表行，`cabinet-host` 的 fail-closed 守卫改为同时检查系统提示人设标记与编码行是否禁用，而不再只看 `defaultId`。
5. **Computer Use 维持关闭**：0.3.0 的 `dsh-web-app` 默认带入 `cua-runtime` 与 `ui-cua`，按既有的 [Computer Use 已否决路线](../../rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md) 在 `cabinet-core.patch.yml` 中作为安全红线禁用，并纳入 Gate 8 红线清单；不随升级放开整机桌面控制。
6. **测试基线与服务环重建**：客户端 assembled boot fixture 改写 `settings/describe` 为 0.3.0 的 `SettingsNamespaceView` 形状，并把 `ui-settings-general.welcomeNoticeVersion` 记为已确认；测试运行时仍保持 React 18.3.1 devDeps，生产 bundle 由模块表提供 React 19.3.1，两者不混装进同一 React 树。宿主测试补挂 `DeepSeekAuth`、认证令牌插件与真实的 `SessionStore` / `createLiveSession`。
   宿主 `sessionQuery` 的冷会话读取改用 `obs.data.readEvents()`，不再读取已弃用的同步 `obs.events`。
   伴生视图的「回到对话」改点 shell 原生首个 Chat 页签：0.3.0 的 `openView(view, focus)` 只接受带 `kind` 的 focus 请求，且会静默忽略未声明 `accepts` 的目标（Chat 即是），旧字符串调用已不能切回对话。
   0.3.0 把设置页 `developer-tools` 行迁到嵌套槽 `settings.general.group.display.item`，并为每个设置条目加了带内联 `display:contents` 的包装；本仓的 native shadow 改挂新槽，隐藏配置动作的 CSS 改为穿透条目包装命中内容节点。
7. **金样按上游格式变化审慎刷新**：system prompt 分段、time-context 的 `<system-reminder>` 包装、subagent relay 来源与 `model/selection` 记录都是 0.3.0 的格式变化，prompt 与 scenario 金样经人工 diff 审阅后刷新，并连续两次 refresh 验证零 diff 不动点。
8. **同线 RC 续升（rc.2 → rc.4）维持边界不变**：当前钉位 `dsh-v0.3.0-rc.4`（`22a53e17f6b4c38096bfa655da76c46f2f9887b3`），`engines.dsh` 下界同步收紧为 `>=0.3.0-rc.4 <0.4.0-0`，分发包版本仍 `0.4.0`。rc.3 把 CUA 默认开启（`enabled` / `offerSkill` 默认 true），第 5 条的 `cua-runtime` / `ui-cua` 整行关闭继续覆盖；`user-questions` 新增阻塞问题 deadline（`timeoutMs` / `watchTimeout` / `holdTimeout`）与 `tool-bash` 的 `description` 执行期可省均为可选、向后兼容面；`working-directory-context.required` 与 `tool-registry-native.allow` 是可选配置；内置 `chat` 预设限 web 工具，不属于 cabinet 三档。默认组合行与依赖集无变化，typecheck 与全量测试零漂移。

## Alternatives considered

- **在同一个包里同时兼容 0.2.x 与 0.3.0**：需要维护两套 `ctx.root` 读取、`tools.getAll()` / `schemas()` 分支、`SessionStore` 导入路径与两套金样矩阵；`engines.dsh` 的硬断代本来就禁止这种混装，故沿用 [DSH 0.2.2 迁移 Note](2026-12-06-dsh-022-migration-and-boundaries.md) 的裁决并直接升版本号。
- **把测试 devDeps 一起升到 React 19**：运行时确实由模块表提供 React 19，但本次红测的真实原因是 WelcomeNotice 弹窗把 `#root` 设为 inert，不是 React 版本；最小 React 19 状态更新在 happy-dom 中也正常工作。单独保持 18.3 的测试 devDeps 能把这次变更收窄在 0.3.0 兼容面，后续若出现真实 API 差异再单开评估。
- **继续在 Headless overlay 中 insert `agent-preset-registry`**：0.3.0 的 base 组合已经有这一行，insert 会产生同 id 的重复条目；虽然 composable 的后者覆盖前者能临时工作，但会让 `--dump-config` 与关闭态审计出现幽灵行。改用配置覆盖并强化守卫才是与上游行模型一致的做法。
- **把 Computer Use 当作上游新增功能一并启用**：它把席位提升为当前登录用户的整机控制，穿过路径围栏与三档隔离；既有否决 Note 的重启条件没有满足，所以只能保持关闭。
- **把 `restrict()` 的错误处理改成完全依赖上游不抛错**：白名单里的三档静态兜底本来就可能包含当前组合未安装的可选工具；直接删掉未知名称过滤会让这类组合进入 fail-closed 锁定。保留双文本识别并在重试前剔除未知名称，才兼容 0.2.x 语义与 0.3.0 的新继承范围。
- **只通过 UI 点击关闭 WelcomeNotice 来修客户端测试**：测试要验证的是账号菜单到真实 Settings 弹窗的路径，不是首次引导；让 fixture 宣称该用户已确认对话框，和上游自己的 assembled fixture 做法一致，也让测试失败点落在真正要守的装配面上。

## Consequences

- **收益**：在 0.3.0-rc.4 上可装、可启动，客户端模块表、工具裁减、宿主守卫、Headless fail-closed 与三档隔离都有真实组合依据；新增的 Computer Use 面按红线关闭；金样与契约同步到新的运行期下限。
- **代价与维护义务**：用户必须使用 DSH `>=0.3.0-rc.4 <0.4.0-0` 与 Node `^24.22.3 || >=26.13.1`，旧宿主按 `engines.dsh` 拒绝安装；`WelcomeNotice` 的版本字符串是测试侧镜像，上游升级文案版本时客户端测试会因弹窗重新出现而显式变红；Headless 守卫的 persona 标记镜像自 `headless.patch.yml`，改人设文案时需同步常量；每次上游新增默认组合行都需要经 closed-set radar 复核是否属于本仓红线。
- **失效边界**：`vendor/dsh` 仍为只读 submodule，任何上游限制都只能在本仓适配层绕行；0.2.2 的迁移 Note 继续作为历史决策与备选记录保留，本文只取代其「当前支持版本 / 升级边界」的事实部分。

## Related

- 前一代迁移：[升级 DSH 0.2.2 架构边界与分发版本 0.3.0](2026-12-06-dsh-022-migration-and-boundaries.md)
- 后续版本边界的现行记录：[升级 DSH 0.4.0-rc.2 架构边界、测试基线与分发版本 0.6.0](2027-01-01-dsh-040-migration-and-boundaries.md)（部分取代本文的当前支持版本、引擎范围与组合边界事实；本文保留 0.3.0 迁移决策本身）
- 产品与 vendor override 现态契约：[product.md](../../../docs/contracts/product.md)
- Computer Use 边界：[Computer Use 不是幕僚台能力](../../rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md)

## Verification

- 客户端装配（Rung 4）：`tests/client/assembled-web-boot.spec.ts` 覆盖真实 `AppWebEntry`、模块表 React 19、Settings 弹窗与账号菜单。
- 客户端根上下文桥：`tests/client/contract-runtime-root.spec.ts` 覆盖 `Context.root` 符号解析、可选服务发布/订阅与普通结构 mock 兜底。
- 宿主组合与守卫（Rung 4）：`tests/host/cabinet-composition.spec.ts` 覆盖发布 patch 的三档预设、Headless overlay、closed-set radar 与 power-user 红线；`tests/host/headless-overlay-guard.spec.ts` 覆盖 persona/编码行守卫。
- 金样与场景（Rung 5）：`tests/host/prompt-and-schema-snapshot.spec.ts` 与 `tests/host/scenario-transcript.spec.ts` 覆盖单轮装配面和完整旅程的归一化不动点。
- 机械门禁：`tests/checks/v2-gates.test.ts`、`tests/checks/protection-floor.test.ts` 与 `pnpm verify` 覆盖红线清单、门禁负例与组合漂移。
- 同线 rc.4 升级：`pnpm sync-dsh -- --tag dsh-v0.3.0-rc.4 --confirm-human-sync` 在 typecheck 通过后写入 `release-verification.json` 的 `0.3.0-rc.4: verified`；`pnpm typecheck` 5 个 program、`pnpm check`（116 文件 890/890 + 17/17 门禁）、`pnpm e2e` 12/12 与 `pnpm check:ci` 全绿，金样零 diff。
