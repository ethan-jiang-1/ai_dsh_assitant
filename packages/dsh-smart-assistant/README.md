---
description: "A DSH V2 bundle providing a configurable desktop cabinet of isolated long-lived executive advisors."
kind: "package-bundle"
---

# dsh-smart-assistant（V2）

装进 DSH **web** profile 后，即可获得一套**规矩硬守、席位可配可复制的桌面个人幕僚团**：保留原生 `ui-sidebar` / `ui-workspace`，1 席 = 1 原生根会话，三档物理能力预设（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）拆散致命三要素。

## 装什么、装到哪

- 这是一个标准 **DSH bundle**（声明有序 `dsh.bundle.patch`: `["./patches/cabinet-core.patch.yml", "./patches/executive-shell.patch.yml"]`），构建期已由 `tsdown` 自闭打包内部领域纯核 `src/core`。
- 主要组合行：`cabinet-host`（通用宿主 + 浏览器客户端半场）、`cabinet-roster`（Web 专有名册与根会话桥）、三档隔离预设 `preset-cabinet-general` / `preset-cabinet-external` / `preset-cabinet-sealed`，以及禁用内置编程预设与 Computer Use 的覆盖行。
- 版本要求：DSH `>=0.4.0-rc.2 <0.5.0-0`（在 `package.json` 的 `engines.dsh` 显式声明；DSH 安装与启动优先按 `engines.dsh` 判定兼容性，不兼容宿主自动拒绝并保持 profile 不变）、Node `^24.22.3 || >=26.13.1`、pnpm `>=10.6.0`。
- 运行期唯一 npm 依赖：`yaml`；全部 `@deepseek-ai/*` 走 `peerDependencies`。

## 安装

推荐建立专用 `assistant` custom profile 并安装 tarball（`--from-default-profile` 仅用于新建 profile，务必带 `--dump-config`）：

```sh
dsh --profile assistant --from-default-profile web --dump-config
dsh plugin --profile assistant add /path/to/dsh-smart-assistant-0.6.0.tgz
dsh --profile assistant --port 0
```

也可在运行中的 Web / Desktop 侧栏 **Plugins → Add plugin → Install a third-party plugin** 填入 tarball 绝对路径，启用后重启 profile。
若用于 Headless / 自动化 profile，切忌只禁用 `cabinet-roster`（否则根宿主平面仍会暴露 `bash`、`web_*`、`tool-agent-team` 与编程提示词）：请将随包导出的 `./headless.patch.yml` 写入该 profile 的 `cordis.patch.yml`（覆盖 `system-prompt`、`agent-instructions`、`skill-filesystem`、`tool-fs`，将 `agent-preset-registry` 的 `default` 设为 `cabinet-general`，并禁用 `cabinet-roster` 与 `tool-bash`、`tool-pwsh`、`tool-jobs`、`tool-web`、`plan-mode`、`tool-subagent-fork`、`tool-subagent-control`、`tool-goal`、`command-goal`、`command-compact`、`tool-agent-team`）。
> 若漏掉该 overlay，`cabinet-host` 会在检测到 `headlessStartup` 且缺少 cabinet 默认预设注册时 fail-closed：拒绝该运行中的所有工具调用并点名 `./headless.patch.yml`，直到 profile 正确合入该层；Web profile 无此服务，不受影响。
> **警告：整块替换（不是深合并）。** DSH 的 `- id:` patch 会整块替换目标行的 `config`，不会按 key 合并。请只在新建的 Headless profile 中整文件写入该 overlay；已有 `cordis.patch.yml` 自定义配置的 profile 必须先把目标行里的自定义键逐键保留，否则这些配置会被静默丢弃。

> 分发包用 `pnpm export-dist`（内部走 `pnpm pack`，会把 `workspace:*` peer 改写成具体 semver）；普通 `npm pack` 会被 `prepack` 硬闸拒绝，只有 `pnpm pack-parity` 以 `DSH_ALLOW_NPM_PACK=1` 读取 npm 文件清单，**其产物不可安装**。

## 验证

```sh
dsh --profile assistant --dump-config
```

输出应包含 `cabinet-host`、`cabinet-roster`、`preset-cabinet-general`、`preset-cabinet-external`、`preset-cabinet-sealed` 以及 `default: cabinet-general`。

## 配置

默认值由 bundle patch 提供；在当前 profile 的 `cordis.patch.yml` 覆盖：

| 行 | 字段 | 默认 |
|---|---|---|
| `cabinet-host` | `dataDir`、`deskDir`、`activePack`、`diagnosticsCommand` | `<DSH_HOME>/cabinet`、`<cabinetHome>/desk`、`executive-cabinet`（亦支持 `<pkg>[:<pack-id>]` 解析伴生包内蓝图）、`false` |
| `agent-preset-registry` | `default` / `selectedDefault` | `cabinet-general` |

用户还可在 `<cabinetHome>/tool-policies.yaml` 声明本地 Sentinel 规则（与随包默认策略及伴生插件规则按物理天花板单调收紧，控管外部 MCP 工具与共享资源访问）；该文件受宿主写保护。

### DSH 0.4 兼容默认

- **自动标题走主模型**：`auxiliary-model-session-title` 设为 `model: primary`，不把自动标题内容交给与主会话不同的 DeepSeek Flash 辅助模型；显式改名不受影响，用户可在 profile patch 改回。
- **关闭 Web 产品遥测**：`product-analytics` 与 `desktop-product-telemetry` 在随包补丁中禁用，保持 0.3 Web 的默认不外发姿态；`bootstrap.mjs` 启动路径仍设 `DSH_TELEMETRY_DISABLED=1`。
- **关闭 Session Log 上传**：`session-log-deepseek` 在随包补丁中禁用，官方模型 API 请求默认不附带 `dsh_session_log`；它与产品遥测是两条独立通道。`ui-settings-session-log` 与 `session-log-download` 保持隐藏，power-user overlay 不恢复；只有显式 profile patch 才能 opt-in。
- **关闭会话全文索引**：`session-search-sqlite` 在随包补丁中禁用；默认 Cabinet 用 Action Board 替换原生 Workspace 内容搜索，`session_recall` 仍使用受控 `sessionQuery`。重新启用需同时引入真实消费者。
- **隐藏共享辅助模型区**：D1 固定会话标题走主路由，默认设置页不再展示共享“辅助模型”选择器；任务级模型设置只保留在 power-user/高级配置中。
- **关闭 `session-environment`**：Workspace 环境附加文件夹不会自动成为所有席位的沙箱可写根或模型上下文；插件仍按会话 cwd、desk 与逐席 `authorizedDirs` 工作。确需多文件夹能力时，先用 profile patch 评估逐席授权与 `cabinet-external` 读/写边界。

## 升级

```sh
dsh plugin --profile assistant add /path/to/<新版本>.tgz
```

重启 profile 生效。用户目录 `<DSH_HOME>/cabinet/` 与自定义席位跨升级保留、永不覆盖。从旧版（DSH `0.3.x`）升级至 `0.6.0` 时，须先将宿主 `dsh` 升级至 `>=0.4.0-rc.2 <0.5.0-0` 并将 Node.js 升级至 `^24.22.3 || >=26.13.1`；旧版 DSH 会按 `engines.dsh` 自动拒绝安装而不破坏原 profile。升级 DSH 本身前请备份 `<DSH_HOME>/storages/{workspace,schedule}.json`（或对应存储）与 Session 日志：0.4 会把它们写成旧 0.3 不能读的 v3/新事件形态，回滚要连同宿主存储恢复。从 V1 升级时可用随发布目录提供的独立安装器 `bootstrap.mjs`（不在 tarball 内）自动剥离已退役的 `selectedDefault: assistant`。

## 卸载与数据

```sh
dsh plugin --profile assistant remove dsh-smart-assistant
# 可选：若从发布目录保留了独立安装器 `bootstrap.mjs`（不在 tarball 内），可清理旧 V1/V2 预设残留：
node bootstrap.mjs --cleanup-legacy --home ~/.dsh-smart-assistant --profile assistant
```

卸载仅移除包与组合行，**完整保留用户数据**（`<DSH_HOME>/cabinet/` 与 `<DSH_HOME>/cache/cabinet/`）。

## 排障

- **装完界面未变化**：重启 `dsh` 进程并硬刷新浏览器（⌘⇧R / Ctrl⇧R）；
- **卸载或从 V1 升级报 `agent-preset/not-found`**：使用独立安装器 `bootstrap.mjs --cleanup-legacy`（随 `_dist/` 单独提供）或在 Settings → Agent 预设重新选择可用档；
- **Headless 出现 pending 行，或所有工具调用被拒并提示 `headless.patch.yml`**：确认 profile patch 已合入随包 `./headless.patch.yml`，并将 `cabinet-roster` 置为 `disabled: true`、`agent-preset-registry` 默认指向一个 cabinet 预设；随后重启 Headless 运行。

## Known Limitations and Deferred Work

本包的自研测试证据**证明不了什么**，采购/集成前请按此清单扣减信心（对应源码仓库 `docs/testing.md` §五台阶与 §七语义）：

- **脚本化模型证明不了模型选择。** 回放（`dsh-llm-replay`）与 `dsh-llm-mock-server` 固定了已有决策、只重跑当前实现；它们不能说明当前模型会不会自己选用 `cabinet_ask`、`cabinet_open_matter` 或遵守新 persona。真模型证据只有 `tests/live/*.live.e2e.ts`（需 `DEEPSEEK_API_KEY`）与 `pnpm eval -- --mode live`，两者缺 Key 时都是可见的 SKIP/BLOCKED，不是通过。
- **`happy-dom` 组件 spec 证明不了真实布局。** `tests/client/*.spec.ts` 只锁槽位注册、读路径与安全 Markdown；真实渲染、窄宽右栏、主题变量与中文文案仍靠浏览器面 `pnpm cdp:journeys`（无 Key 回放、12 条冻结旅程（J1–J12），同验 DOM 与落盘；CI 阻塞门）。
- **`tests/host/cabinet-host-and-roster.spec.ts` 是真服务单元级契约回归。** 它使用 DSH 原生测试底座（`createRealCabinetHarness` / `mountAgentLoopTestDependencies`、真实 `Agent`/`Session`、`ToolRuntime` 与 `SystemPrompt`）钉住服务与派遣边界契约，不依赖私域 `FakeAgent`；端到端真实模型循环见 `real-loop-replay-and-chaos.spec.ts`（rung 2）、换目录与预设切换另见 `cabinet-service-contracts.spec.ts`、其余真栈证据在 `cabinet-host-hmr-safety.spec.ts`（rung 3）、`cabinet-composition.spec.ts`（rung 4，真 Loader + 真 patch）与 `pnpm release-smoke`（安装产物）。
- **`cabinet-composition.spec.ts` 只证明 host 面。** 它用 test-only `cordis.yml` + 真 patch 证明发布出口解析、默认 config 推导与三档注册；**逐档工具枚举**需要 launcher 提供的 `dshHome`/`agentsHome` 闭包（当前 `skill-filesystem` 在 test-only 组合里 never started），仍由 rung 2/5 与发版地板承担。
- **`cabinet-sealed` 的"零网络"由结构保证，非运行时封堵。** `node:vm` 沙箱去掉 `fetch`，但整机断网依赖 DSH 原生 sandbox 能力；本包的测试只断言工具面不挂 `web_*`。
- **DSH 0.4 的 Workspace 附加文件夹不会自动成为席位写根。** 本包关闭 `session-environment`；给原生 Workspace 加文件夹不会扩大任何席位的沙箱可写面。需要多文件夹时，先按逐席 `authorizedDirs` 与 `cabinet-external` 读写边界设计再改 profile。
- **原生编辑改写「私人幕僚台」主目录可能产生同名 Workspace。** 本包仍按 deskDir 取/建 Workspace；若主目录被改走，新会话会在新建的同名 Workspace 中落在 desk，旧会话与文件不丢但分组可能分裂。
- 延后项：per-file 覆盖率阈值（`src/core`）、持久化格式变更登记（tombstone 等价物）、性能预算门（本地可选 `pre-push` 防线已通过源码仓 `pnpm install-hooks` 提供）。
