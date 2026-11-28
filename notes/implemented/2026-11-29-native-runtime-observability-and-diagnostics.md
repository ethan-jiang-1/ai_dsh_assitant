# DSH 原生兼容运行态留痕与多席现场还原诊断体系

日期：2026-11-29 · 状态：**implemented**（完整需求推敲、验收标准与落地台账已归档于 [261129-native-runtime-observability-and-diagnostics.md](../../_backlog/_archive/settled_issues/261129-native-runtime-observability-and-diagnostics.md)）

## 问题与动机

`dsh-smart-assistant` 在 V3 演进为「前台唯一主理人 + 后台异步隔离幕僚室（1 席 = 1 原生根会话）」后，运行态控制面包含 `AsyncDispatchCoordinator`、动态 `confidentialRead` Lite-IFC、来源分轨活记忆、`inbox-watcher` 与主理人默认 `reasoningEffort: 'low'` 覆写。此前存在两处系统性可观测盲区：

1. **Cordis `WARN(2)` 黑洞**：上游 `vendor/dsh/vendor/cordis/src/logger.ts` 定义 `LoggerLevel { ERROR = 0, INFO = 1, WARN = 2, DEBUG = 3 }` 且按 `targetLevel < level` 过滤；内建 `ctx.logger.buffer` 默认 `INFO(1)`，而 `app-boot` 的 `levels: { default: 2 }` exporter 在 `boot()` 结束时即 dispose，导致全仓既有 11 处 `ctx.logger.warn(...)` 在运行期全部静默丢失且无轮转落盘；
2. **跨席异步现场难以还原**：事后复盘一次多席派单、审批阻塞、提示词头漂移或记忆误写仍依赖手写一次性脚本解包，且缺乏与原生 Session Inspector / `/export` ZIP 对齐的统一因果时间线。

## 已落地设计（100% DSH 原生扩展 · 零改 `vendor/dsh/` · 零第二事实源）

1. **切片 O1 · Host 原生三层留痕 + `/cabinet-diagnostics`**（[observability.ts](../../packages/dsh-smart-assistant/src/host/observability.ts) · [diagnostics-command.ts](../../packages/dsh-smart-assistant/src/host/diagnostics-command.ts)）：
   - **进程状态层**：在 `cabinet-host` 内注册唯一常驻 Cordis logger exporter（`levels: { default: 2 }`），随 fiber 自动 dispose；维护 200 条内存环形缓冲 + `<DSH_HOME>/logs/cabinet-host.log`（256 KiB 有界轮转至 `.1`）；写前统一走 `redactLogText` 脱敏 `token=` / `Bearer` / `sk-` / 凭据键，并通过 `safeFormatArg` 安全处理循环引用、`Error` 与 `BigInt`。全仓 11 处原有 `ctx.logger.warn` 与新增控制面告警统一迁移至 `cabinetLogger(ctx, subsys)`（`cabinet:host|ifc|brain|roster|dispatch|inbox|routes`），并保留对单测自有属性 spy 的兼容；
   - **会话决策层**：封装 `recordCabinetTrace(session, type, data, options)` 调用 `@deepseek-ai/dsh-session` 官方导出 `appendPluginRecord`（`ignorable: true`，零进入 `session.deriveMessages()`，不扰动 KV Cache），通过 `declare module '@deepseek-ai/dsh-session/types'` 扩充 `PluginRecordMap` 6 类记录：`plugin:cabinet/ifc-gate`（含 `write-budget-ask`）、`plugin:cabinet/dispatch`、`plugin:cabinet/memory`、`plugin:cabinet/effort-override`、`plugin:cabinet/verify`、`plugin:cabinet/lifecycle`。所有在 `session/event` 同步回调栈内的调用显式 `{ defer: true }` 并带重入异常兜底 `queueMicrotask` 退化；
   - **命令层**：经可选 `ctx.inject(['commands'], ...)` 注册原生斜杠命令 `/cabinet-diagnostics [status | dispatches | taint | logs [n]]`（由 `@deepseek-ai/dsh-commands` 自动落盘原生 `command/run` + `command/done`），Headless 缺失 `commands` 服务时零 pending 激活，内存环为空时自动回退读取盘上 `cabinet-host.log`。
2. **切片 O2 · Dev 原生观测直通车与排障手册**（[debug.overlay.yml](../../tools/dev/overlays/debug.overlay.yml) · [run-ops.md](../../docs/guides/run-ops.md) · [start.sh](../../tools/dev/start.sh)）：
   - 新增 dev-only overlay `tools/dev/overlays/debug.overlay.yml`，启用原生 `ui-trajectory`（`disabled: false`）、`@deepseek-ai/dsh-experimental-inspector`（`captureFetch: true`）与 `@deepseek-ai/dsh-experimental-session-inspector`；核心 `cordis.patch.yml` 保持零实验包（Gate 8 机械守卫）；
   - 修复 `tools/dev/start.sh` 参数转发遇到裸 `--` 直接透传导致 `pnpm start --fresh -- --patch ...` 报 `unknown option '--patch'` 的问题；
   - 在 [docs/guides/run-ops.md](../../docs/guides/run-ops.md) 补齐「第一档 5 秒 `/cabinet-diagnostics` → 第二档 Dev Overlay 实时深潜 → 第三档 10 秒 `pnpm diagnose --cabinet` 离线多席复盘」三档运维手册。
3. **切片 O3 · 离线多席现场还原探针 `pnpm diagnose`**（[diagnose-core.mjs](../../probes/diagnose/diagnose-core.mjs) · [diagnose-probe.mjs](../../probes/diagnose/diagnose-probe.mjs) · [README.md](../../probes/diagnose/README.md)）：
   - 严守 Gate 9 双 home 铁律（默认仅读 `runtime/harness-home`，显式 `--home <dir>` 才读指定目录，绝不隐式读取 `~/.dsh`）；`encodeBucketDir` 逐字符对齐 `vendor/dsh` `session-persistence-jsonl` `projectKey(cwd)`（含 `~XXXX` 非 ASCII/空格转义与 251 字符截断）；
   - 跨席联邦拓扑 BFS 串联主理人根会话 + 被委派隔离专席根会话（通过 `plugin:cabinet/dispatch` / `dispatches.json` / `cabinet-consult`）+ 子代理树（`parentSession`），对齐 `dsh-session-stats` 指标口径并按 `session/end-seed { inherited: true }` 跳过 fork 继承前缀防重复计费；
   - 事后只读检测 5 类 V3 反模式：`b8-header-drift`、`context-leak`、`l0-overwrite-or-effort-miss`、`memory-raw-fs-attempt`、`dispatch-anomaly`，并按时间窗关联 `<DSH_HOME>/logs/cabinet-host.log` 与 `<cabinetHome>/audit/ifc-audit.jsonl`。

## 实测负知识（防复犯）

1. **DSH `session.v4.jsonl.zstd` 是多帧串联 Zstandard 文件**：Node 22 的 `zlib.zstdDecompressSync(buf)` 遇到串联帧会在第 1 帧结束后停止，丢失后续所有事件。`decodeMultiFrameZstd` 必须按 RFC 8878 逐帧解析（含 content checksum 4 字节与 §3.1.2 Skippable Frame `0x184D2A50..0x184D2A5F`），单帧 `zstdDecompressSync` 用 `try/catch` 隔离正在写入或损坏的尾帧，并收集 `Buffer` 列表最后统一 `Buffer.concat(...).toString('utf8')`。
2. **DSH v4 `request/header` 与 `system/message` 真实契约**：v4 中 `reasoningEffort` 位于 `request/header` 的 `data.header.config.reasoningEffort`（`EpochHeader.system` 已退役），渲染后的系统提示词落在独立事件 `system/message`（`data.message.content`）；重启后的 `request/header` 携带 `reason: 'resume'`，不应误判为 `b8-header-drift`。
3. **长驻根会话的反模式必须按当轮追踪**：V3 主理人是长期单根会话，第 1 轮通常是简短寒暄或 Hero 起步胶囊；`l0-overwrite-or-effort-miss` 若跨轮复用 `firstHumanText` 会对后续正式交付写入产生系统性误报，必须按每轮人类输入（`currentTurnHumanText` / `currentTurnSawFileInput`）当轮判定。

## 最终实跑验收证据（2026-11-29 · 提交 `b94b5f3` · `c4a8fc3` · `4a249de`）

- **单元测试与负控**：`tests/host/observability.spec.ts`（3/3：Cordis `WARN(2)` 丢失负控 + 脱敏/轮转/dispose + 真实 `SessionStore` 6 类 `plugin:cabinet/*` 重入安全与零 `deriveMessages()` 污染 + Headless/Interactive `/cabinet-diagnostics` 与空环读盘回退）及 `tests/host/session-diagnose.spec.ts`（3/3：真 DSH v4 `request/header` + `system/message`、带 `ZSTD_c_checksumFlag: 1` 多帧 + Skippable Frame + 损坏尾帧恢复、fork `ownOnly`、跨席+子代理联邦 5 类反模式、多轮寒暄→正式交付与 `resume` 零误报）全绿；
- **组合与真机 E2E 验证**：
  - `pnpm dsh --profile dev --patch tools/dev/overlays/debug.overlay.yml --dump-config` 实证启用 `ui-trajectory` / `experimental-inspector`（`captureFetch: true`）/ `session-inspector`，默认配置 0 实验包；
  - 隔离 `dev` Web + `debug.overlay.yml` + 无头 Chrome CDP 实测 `+` 命令面板可见 `/cabinet-diagnostics`，且 `pnpm diagnose --cabinet --home <isolated-e2e-home>` 完整解包真实多帧 `session.v4.jsonl.zstd`（24 事件），准确还原 `turns=1 steps=1 hdrs=1 effort=low` 与原生 `plugin:cabinet/effort-override` 记录（0 smells）；
- **全仓门禁、发包与盲审**：`pnpm check` 全绿（`typecheck` 0 错、`test` 17 套件 / 91 通过、`verify` 17/17 通过，Gate 5 `vendor/dsh` 零改动）；`pnpm export-dist` 14/14 通过（40 文件、18 具体 peer、7 个 `lib/` 文件 0 泄漏）；`pnpm release-smoke` 8/8 通过（含干净 Headless 与 Web 真起 `/api/cabinet.state ok=true, seats=4`）；独立只读盲审复核裁决 **PASS (0 blockers)**。
