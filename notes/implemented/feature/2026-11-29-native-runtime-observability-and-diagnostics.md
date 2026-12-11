# Agent Note: DSH 原生运行态留痕与多席现场还原诊断

Status: implemented

## Problem

`dsh-smart-assistant` 在 V3 演进为「前台唯一主理人 + 后台异步隔离幕僚室」后，运行态控制面包含 `CabinetRosterService` 的派单协调、动态 `confidentialRead` Lite-IFC、来源分轨活记忆、`DeskInboxWatcher` 与主理人默认 `reasoningEffort: 'low'` 覆写。此前存在两处系统性可观测盲区：

1. **Cordis `WARN(2)` 黑洞**——上游 logger 按 `targetLevel < level` 过滤，内建 `ctx.logger.buffer` 默认 `INFO(1)`，而 `app-boot` 的 `levels: { default: 2 }` exporter 在 `boot()` 结束时就被 dispose；结果是全仓 11 处 `ctx.logger.warn(...)` 在运行期全部静默丢失，也没有轮转落盘；
2. **跨席异步现场难以还原**——事后复盘一次多席派单、审批阻塞、提示头漂移或记忆误写仍要靠手写一次性脚本解包，且缺少与原生 Session Inspector / `/export` 对齐的统一因果时间线。

## Decision

**进程状态层。** `cabinet-host` 内注册唯一常驻 Cordis logger exporter（`levels: { default: 2 }`），随 fiber 自动 dispose；维护 200 条内存环形缓冲与 `<DSH_HOME>/logs/cabinet-host.log`（256 KiB 有界轮转到 `.1`）。写前统一走 `redactLogText` 脱敏 `token=` / `Bearer` / `sk-` / 凭据键，并用 `safeFormatArg` 处理循环引用、`Error` 与 `BigInt`。全仓的 `ctx.logger.warn` 统一经 `cabinetLogger(ctx, subsys)`，`subsys` 取 `cabinet:brain|routes|ifc|roster|dispatch|inbox|verify`。

**会话决策层。** `recordCabinetTrace(session, type, data, options)` 调用上游 `appendPluginRecord`（`ignorable: true`，不进 `session.deriveMessages()`，不扰动 KV Cache），并通过 `declare module` 扩充 6 类原生记录：`plugin:cabinet/ifc-gate`（含 `write-budget-ask`）、`plugin:cabinet/dispatch`、`plugin:cabinet/memory`、`plugin:cabinet/effort-override`、`plugin:cabinet/verify`、`plugin:cabinet/lifecycle`。凡在 `session/event` 同步回调栈内调用，显式 `{ defer: true }` 并以 `queueMicrotask` 写退化兜底。

**命令层。** 经可选 `ctx.inject(['commands'], ...)` 注册原生斜杠命令 `/cabinet-diagnostics [status | dispatches | taint | logs [n]]`（`command/run` 与 `command/done` 由 `dsh-commands` 自动落盘）。Headless 缺 `commands` 服务时零 pending 激活；内存环为空时回退读盘上日志。

**Dev 观测直通车。** 新增 dev-only overlay [`tools/dev/overlays/debug.overlay.yml`](../../../tools/dev/overlays/debug.overlay.yml)（经 `pnpm start -- --debug` 注入，不复用给常规 `pnpm start`），解禁原生 `ui-trajectory`、开启 `diagnosticsCommand`，并借用上游开发者工具三件套 `dsh-experimental-inspector`（`captureFetch: true`）、`dsh-experimental-session-inspector` 与 `dsh-experimental-client-ui-stats`；发行包对上游 `vendor/dsh/packages/experimental/` 全量实验包保持零依赖（由门禁 6a / 8 / 12 动态读取上游目录机械守卫 `cordis.patch.yml`、`headless.patch.yml`、`package.json` 含 `peerDependencies` 与 `src/**` 导入）。排障分档写在 [`docs/guides/run-ops.md`](../../../docs/guides/run-ops.md)。

**离线多席还原探针。** [`probes/diagnose/`](../../../probes/diagnose/README.md) 从会话日志重建跨席联邦拓扑：主理人根会话 + 被委派隔离专席（经 `plugin:cabinet/dispatch` / `dispatches.json` / `cabinet-consult`）+ 子代理树（`parentSession`），对齐 `dsh-session-stats` 指标口径，并按 `session/end-seed { inherited: true }` 跳过 fork 继承前缀防重复计费。事后只读检测初始 5 类 V3 反模式（`b8-header-drift`、`context-leak`、`l0-overwrite-or-effort-miss`、`memory-raw-fs-attempt`、`dispatch-anomaly`；后续随 V5 多事项演进扩充至 V3+V5 共 13 类，现行清单见 [`probes/diagnose/README.md`](../../../probes/diagnose/README.md)），并按时间窗关联宿主日志与 `audit/ifc-approvals.jsonl`。

## Alternatives considered

**自建独立日志服务或第二事实源**——否决。任何落在 Cordis 之外的状态都会与原生 fiber 生命周期脱钩（dispose 时漏写、重启后读到孤儿），也让「一条会话日志能否重建现场」这个核心问题变成两个答案。

**把诊断记录写成普通会话事件**——否决。会进入 `deriveMessages()`，既改模型可见上下文又打碎 Prompt Cache；上游 `appendPluginRecord({ ignorable: true })` 正是为这类旁路记录准备的。

**把 inspector 类实验包放进核心 `cordis.patch.yml`**——否决。实验包会污染发布闭包（且 `captureFetch: true` 会明文抓取请求头）；dev overlay 让「开发者能看」与「用户装了」物理分离，门禁 6a / 8 / 12 从 `vendor/dsh/packages/experimental/` 动态收集全量实验包名并在四条泄漏口机械阻断。

**把 Computer Use 和检查器放进同一份 dev overlay**——否决。检查器只读运行态；Computer Use 让模型操作整台 Mac。这条路见 [Computer Use 不是幕僚台能力](../../rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md)。

**探针默认读用户日常 `~/.dsh`**——否决。双 home 铁律（门禁 9）下，排障工具读日用 home 会让人误以为 dev 环境出问题，也让 CI 与本地结果不可比；默认只读 `runtime/harness-home`，显式 `--home <dir>` 才允许换。

## Consequences

警告不再静默消失，且日志有界不会长成无名大文件；会话内旁路记录让「为什么这次派单卡住」可以从一条日志回答，而不是考古运行内存。代价是每个控制面动作都要过一次脱敏与格式安全，且插件记录类型需要 `declare module` 声明——新增一类记录必须同时改扩充表，否则类型面失配。

## Negative knowledge

**`session.v4.jsonl.zstd` 是多帧串联 Zstandard。** Node 22 的 `zstdDecompressSync` 遇到串联帧会在第 1 帧结束处停止，丢掉后续全部事件。必须按 RFC 8878 逐帧解析（含 content checksum 4 字节与 Skippable Frame `0x184D2A50..0x184D2A5F`），单帧解压用 `try/catch` 隔离正在写入或损坏的尾帧，最后统一 `Buffer.concat(...)`。

**v4 的 `request/header` 与 `system/message` 契约。** `reasoningEffort` 在 `request/header` 的 `data.header.config.reasoningEffort`（`EpochHeader.system` 已退役），渲染后的系统提示落在独立事件 `system/message` 的 `data.message.content`；重启后的 `request/header` 带 `reason: 'resume'`，不应判为 `b8-header-drift`。

**长驻根会话的反模式必须按当轮判定。** 主理人是长期单根会话，第 1 轮往往只是寒暄或 Hero 起手胶囊；`l0-overwrite-or-effort-miss` 若跨轮复用上一轮的人类输入，会对后续正式交付产生系统性误报。按每轮的人类输入（`currentTurnHumanText` / `currentTurnSawFileInput`）判定。

## Testing

`tests/host/observability.spec.ts` 用真实 `SessionStore` 钉住 `WARN(2)` 丢失负控、脱敏/轮转/dispose、6 类记录的 `deriveMessages()` 零污染与 Headless 回退；`tests/host/session-diagnose.spec.ts` 用真实 v4 日志钉住多帧 + Skippable Frame + 损坏尾帧恢复、fork `ownOnly`、跨席与子代理联邦的反模式体检，以及 `resume` 零误报。
