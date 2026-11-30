---
status: 已结
opened: 2026-11-29
---

# 推敲：DSH 原生兼容运行态留痕补齐与多席现场还原诊断探针体系

> 立卡：2026-11-29 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented（[2026-11-29-native-runtime-observability-and-diagnostics.md](../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md)） ｜ 审查：agent（PASS，0 blockers） ｜ 可关闭：是 ｜ 结案：2026-11-29 ｜ 授权：2026-11-29 用户以 `/goal` 授权按推荐默认（Q1-A / Q2-A / Q3-A）落地

**问题与期望结果：** 当前 `dsh-smart-assistant`（V3 前台唯一主理人 + 后台异步隔离幕僚室）已落地 `AsyncDispatchCoordinator`、动态 `confidentialRead` Lite-IFC、来源分轨活记忆、`inbox-watcher` 与 `reasoningEffort: 'low'` 覆写等复杂运行态控制面，但运行期可观测性几乎盲飞：全仓现有 **11 处 `ctx.logger.warn(...)` 全被 Cordis 默认 `INFO(1)` 阈值静默吞掉**，既无落盘宿主日志也无会话内决策留痕；事后排查或还原用户现场（如某次连灌 3 单谁卡审批、主理人是否真降档、B8 提示头是否漂移破缓存、为什么某次外联没弹或误弹 IFC 审批、记忆为何入待审）仍需手写一次性脚本解包翻找。期望参考同源项目 `ai_dsh_company` 已验证的原生可观测模式（`ai_dsh_company/_backlog/_archive/settled_issues/2026-11-28-runtime-logging-and-diagnostic-probes.md`），在**绝对不碰 `vendor/dsh/`、100% 复用 DSH 原生扩展机制、不建第二事实源**的前提下，补齐适配本仓「1 席 = 1 原生根会话 + 跨根异步派单」架构的三层原生留痕、现场自检命令、开发态原生观测直通车与一键离线多席诊断/现场还原探针。

**当前情况：** 切片 O1–O3 全部落地并经独立只读盲审复核（`PASS, 0 blockers`），正式实现笔记已沉淀至 [2026-11-29-native-runtime-observability-and-diagnostics.md](../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md)，本卡按关闭条件结案归档。

**未决问题：** 无（Q1-A / Q2-A / Q3-A 全部按授权落地并实跑验收通过）。

**下一步：** 已结案归档；后续若需前端客户端错误回传或扩充更多 `plugin:cabinet/lifecycle` 埋点可按新卡迭代。

---

## 已知与未决

### 已知事实（2026-11-29 本仓 `vendor/dsh` 与源码核验）

1. **Cordis `WARN` 黑洞在本仓已真实存在**：
   - `vendor/dsh/vendor/cordis/src/logger.ts` 定义 `LoggerLevel { ERROR = 0, INFO = 1, WARN = 2, DEBUG = 3 }`，过滤条件 `if (targetLevel < level) continue`；内建 `ctx.logger.buffer` 默认 `targetLevel = INFO (1)`，而 `app-boot` 的 `levels: { default: 2 }` exporter 在 `boot()` 结束时即 dispose；
   - 本仓 [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L351)、[cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L136)、[roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L127) 共 **11 处 `ctx.logger.warn(...)`** 在运行期全部静默丢失，且无常驻轮转日志落盘。
2. **本仓 `vendor/dsh` 原生可观测能力 100% 就绪（零需改上游）**：
   - **插件会话留痕**：`vendor/dsh/packages/core/session/src/index.ts#L492-L512` 公开导出 `appendPluginRecord(session, 'plugin:cabinet/...', data)` 与 `pluginRecordOf(event)`，写入 `ignorable: true` 纯 log-only 记录——**零模型可见、零 KV Cache 影响**，自动随 `/export` ZIP 与原生 **Session Inspector** 流转；
   - **命令原生审计**：`@deepseek-ai/dsh-commands` 自动落盘 `command/run` + `command/done`（带 `commandId`、入参、耗时与成败）；
   - **开发态实时观测包**：`vendor/dsh/packages/experimental/inspector-profile/cordis.patch.yml` 提供官方 `experimental-inspector`（`captureFetch: true`）与 `session-inspector`，`dsh-client-ui-trajectory` 已在 Web 默认闭包中；
   - **门禁兼容核查**：Gate 2 仅禁手写 `session.v*.jsonl` 文件（走官方 `appendPluginRecord` 100% 合规）；Gate 8 严禁实验包进核心 `cordis.patch.yml`，故 `inspector-profile` 只放 dev-only overlay（`tools/dev/overlays/debug.overlay.yml`），零污染产品分发包；Gate 1 严禁 `cabinet-core` 导入 `@deepseek-ai/*`，故所有 Cordis exporter / `appendPluginRecord` / `dsh-commands` 适配全住在 `packages/dsh-smart-assistant/src/host/observability.ts`，纯脱敏与轮转工具可按需放 `cabinet-core` 或宿主侧。
3. **本仓 V3 架构相对 `ai_dsh_company` 的核心差异（决定探针设计不能照搬单树）**：
   - `ai_dsh_company` 是单 Lead 会话 + `parentSession`/`team/member` 子树；
   - 本仓 `dsh-smart-assistant` V3 是 **「1 席 = 1 原生根会话」的跨根联邦拓扑**：主理人根会话通过 `cabinet_ask` 异步唤起同工作区下多个隔离专席根会话（`cabinet-consult` / `cabinet-dispatch-result` + `dispatchId` 串联），各专席下还可派生子代理；
   - 因此离线现场还原必须**既支持单会话 / `parentSession` 子代理树，也支持 `--cabinet` 跨席联邦视图**（通过 `cabinet.yaml` + `dispatches.json` + `plugin:cabinet/dispatch` + `cabinet-consult` 把主理人 + 被委派专席 + 各自子代理按时间窗拼成完整因果图与成本总账）。

### 未决问题（待用户拍板）

1. **Q1 · 是否附带前端客户端错误轻量回传（零超客户端 `<1,000` 行预算）**：
   - **推荐（A）· 先聚焦 Host 三层留痕 + 离线诊断探针（客户端 0 行增量）**：当前 `src/client/` 已 997/1,000 行，把客户端错误通道后置（或与快速对话 UX 卡预算一并评估），先 100% 无阻塞把 Host + Dev Overlay + `pnpm diagnose` 闭环落地。
   - **备选（B）· 同期补 `POST /api/cabinet.client-log` 与前端 10 行错误捕获**：把浏览器未捕获异常与 API 失败同落 `cabinet-client-errors.log`（需从客户端 1,000 行预算中腾出 ~12 行）。
2. **Q2 · `/cabinet-diagnostics` 斜杠命令输出语言**：
   - **推荐（A）· 简洁英文结构化摘要（含中文标题/席位原名透传）**：便于终端与 Agent 机器解析、避免中英混排歧义，也保持零多语维护成本。
   - **备选（B）· 纯中文面向桌面用户阅读格式**。
3. **Q3 · `pnpm diagnose` 入口与默认行为**：
   - **推荐（A）· 统一单入口 `pnpm diagnose`**：默认读隔离 dev home（`runtime/harness-home`，遵守 Gate 9 双 home 铁律，显式 `--home <dir>` 才读指定目录，绝不隐式碰 `~/.dsh`）；无参数默认诊断最近活跃的主理人会话，加 `--cabinet` 展开完整跨席联邦因果图 + 成本总账 + 5 类 V3 反模式体检 + 日志时间窗切片，加 `--json` 供 Agent/脚本直接消费。

---

## 方案与取舍（DSH 原生兼容扩充 · 四层闭环）

### 一、Host 原生三层留痕（`O1` · 绝不造第二事实源）

| 归属层 | DSH 原生载体 | 覆盖点与留痕字段 | 硬约束 |
|---|---|---|---|
| **命令层** | `@deepseek-ai/dsh-commands` 原生 `command/run` + `command/done` | `/cabinet-diagnostics` 等所有斜杠命令的入参、耗时、成败 | 零自建命令日志；探针直接配对消费 |
| **会话决策层** | `@deepseek-ai/dsh-session` 原生 `appendPluginRecord(session, 'plugin:cabinet/...', data)`（`ignorable: true`） | • `plugin:cabinet/ifc-gate`：`{ kind, outcome, seatId, toolName, reason?, taint?: { confidentialRead, untrustedInput } }`<br>• `plugin:cabinet/dispatch`：`{ phase: 'enqueue'\|'fifo'\|'busy'\|'waiting_approval'\|'coalesce'\|'wakeup'\|'circuit_break'\|'interrupted', dispatchId, fromSeatId, toSeatId, toSessionId?, durationMs? }`<br>• `plugin:cabinet/memory`：`{ op: 'apply'\|'supersede'\|'pending'\|'reject'\|'revert'\|'consolidate'\|'conflict'\|'delta_inject', targetFile?, rev?, chars?, reason? }`<br>• `plugin:cabinet/effort-override`：`{ applied, seatId, from?, to?, reason }`<br>• `plugin:cabinet/verify`：`{ tool: 'cabinet_calc'\|'verify_deliverable', pass, dirtySource?, errorsCount? }`<br>• `plugin:cabinet/lifecycle`：`{ op: 'inbox_arrive'\|'inbox_dispatch'\|'seat_lazy_wake'\|'seat_rotate'\|'desk_relocate', seatId?, detail? }` | 严禁在 `session/event` 同步回调栈内重入调用（`queueMicrotask` 或事件回调外调用，且 `try/catch` fail-safe 退化到 `ctx.logger`）；绝不放业务权威状态（只存可丢弃诊断留痕）；经 `declare module '@deepseek-ai/dsh-session'` 补齐 `PluginRecordMap` 类型；零进入 `session.deriveMessages()` |
| **进程状态层** | `ctx.logger('cabinet:<subsys>')` + **唯一一个**常驻 Cordis exporter（`levels: { default: 2 }`） | 规范全仓现有 11 处 `ctx.logger.warn` 与新增状态跃迁为 `cabinet:host` / `cabinet:ifc` / `cabinet:brain` / `cabinet:roster` / `cabinet:dispatch` / `cabinet:inbox` / `cabinet:routes`；会话层 `deny`/`error`/`circuit_break` 同步打一条 `warn` 便于进程视角秒见 | 绑定 `cabinet-host` fiber 自动 dispose（不泄漏重复监听）；200 条内存环形缓冲 + 有界轮转文件 `<DSH_HOME>/logs/cabinet-host.log`（256 KiB 上限，写前脱敏 `token=`/`Bearer`/`sk-`/凭据，循环引用 `Error` 安全格式化，全量 fail-safe）；绝不记模型流式 token 或高频普通文件读 |

- **现有 `ifc-audit.jsonl` 的关系**：`cabinet/audit/ifc-audit.jsonl` 是面向桌面用户「幕僚室 → 审计流水」面板的业务可读摘要表（保留不变）；`plugin:cabinet/ifc-gate` 是写入原生会话日志的因果诊断轨迹（随 `/export` 和 Session Inspector 与 `tool/call` 精确按 `seq` 对齐），两者通过同一封装入口同步写入，杜绝口径漂移。

### 二、现场自检命令 `/cabinet-diagnostics`（`O1` · 5 秒现场秒查）

- 在 `cabinet-host` 中通过可选注入 `commands`（`ctx.inject(['commands'], ...)`，确保 Headless 无 `commands` 服务时同样零 pending 激活！）注册 `/cabinet-diagnostics`（支持子参数 `status` [默认] / `dispatches` / `taint` / `logs`）；
- 返回实时只读快照：当前 `dataDir` / `deskDir` / `manifest.revision`、各席位绑定 `sessionId` / `preset` / 活跃态、在途与中断 `dispatches` 列表、当前与主理人会话污点态（`confidentialRead` / `untrustedInput`）、`memoryRev` / 待确认提案数 / 冻结冲突数、`inbox-watcher` 状态、以及常驻 exporter 捕获的最近 15 条 `cabinet:*` 宿主告警（内存环 + 盘上文件回退）；
- 零消耗模型 token、零污染对话上下文，产品态与开发态通用。

### 三、开发态原生观测直通车（`O2` · 零污染产品包）

- 新增 dev-only overlay `tools/dev/overlays/debug.overlay.yml`：启用原生 `ui-trajectory`（确保 `disabled: false`）并挂载官方 `experimental-inspector`（`captureFetch: true`）与 `session-inspector`（直接复用 `vendor/dsh/packages/experimental/inspector-profile/cordis.patch.yml` 的原生行）；
- 核验 `tools/dev/dsh.mjs` 与 `tools/dev/start.sh` 对 `--patch tools/dev/overlays/debug.overlay.yml` 的透传顺序（确保用户/调试 `--patch` 排在 dev overlay 之后生效）；
- 配套在 `docs/guides/run-ops.md`（或 `docs/guides/bootstrap.md` / `docs/testing.md`）沉淀「三档排障手册」：
  1. **第一档（5s · 现场秒查）**：会话内 `/cabinet-diagnostics` + 原生 Settings → Plugin Inventory；
  2. **第二档（实时深潜）**：`pnpm start --fresh -- --patch tools/dev/overlays/debug.overlay.yml` 打开原生 **Trajectory**（TTFT/Decode/Tool 泳道）、原生 **Session Log（Session Inspector）** 过滤 `plugin:cabinet/` 与 `command/`、`Cmd+Shift+.` 查 Cordis Fiber 树与 Host Fetch；
  3. **第三档（10s · 离线多席复盘与现场还原）**：原生 `/export` ZIP + `pnpm diagnose --cabinet`。

### 四、一键离线多席诊断与现场还原探针（`O3` · `pnpm diagnose`）

- 拆分为纯只读分析核（如 `tools/dev/session-diagnose.mjs` 或 `probes/diagnose/diagnose-core.mjs`）+ CLI 入口（`probes/diagnose/diagnose-probe.mjs`，注册 `package.json` `"diagnose": "node probes/diagnose/diagnose-probe.mjs"`）：
  1. **严格双 home 与单 bucket 寻址**：默认读 `<repo>/runtime/harness-home`（遵守 Gate 9，不隐式读 `~/.dsh`）；显式 `--home <path>` 可诊断任意隔离目录或解包后的 `/export` ZIP；严格按目标 `deskDir` 对应的 workspace bucket 寻址，不扫全盘；
  2. **跨席联邦拓扑还原（`--cabinet`）**：读取 `cabinet/cabinet.yaml` + `cabinet/dispatches.json` + 主理人会话 JSONL（支持原生明文与 zstd 压缩日志解码，自动跳过 `fork` 的 `session/end-seed { inherited: true }` 前缀防重复计费），沿 `plugin:cabinet/dispatch`、`cabinet-consult`、`cabinet-dispatch-result` 与 `parentSession` 串联同一时间窗内主理人 + 被委派专席 + 子代理的完整拓扑；
  3. **分席位 & 整场指标总账**：对齐 `dsh-session-stats` 口径输出 `turns / steps / llmMs / toolMs / wallMs / toolCalls / toolErrors / inTok / outTok / cacheRead / cacheHitRate / maxContext`；
  4. **V3 专属反模式体检（纯事后只读，不往模型注入软提醒）**：
     - `b8-header-drift`：同会话 `request/header > 1` 导致 Prompt Cache 失血；
     - `context-leak`：系统提示混入仓根 `AGENTS.md` 或 `<available_skills>` 出现仓内研发技能；
     - `l0-overwrite-or-effort-miss`：无真实文件轻聊却写入 `deliverables/`，或主理人 `reasoningEffort` 未按预期落盘；
     - `memory-raw-fs-attempt`：模型尝试裸 `edit`/`write` `USER.md`/`shared/MEMORY.md` 触发拦截或提权；
     - `dispatch-anomaly`：`busy_with_user` 误拒、审批久等未解、`maxConsecutiveWakes` 熔断、残留 `interrupted`；
  5. **统一时间线与日志关联**：按 `[startTime, endTime]` 时间窗切片关联 `<DSH_HOME>/logs/cabinet-host.log` 与 `<cabinetHome>/audit/ifc-audit.jsonl`，输出可读文本报告或 `--json` 机器可读报告，10 秒内还原完整事故现场。

### 备选方案与取舍

- **放弃自建独立 `cabinet-events.jsonl` 与专有 Web 诊断页**：会制造第二事实源、破坏客户端 `<1,000` 行红线、且无法随原生 `/export` 与 Session Inspector 流转。
- **放弃运行期向模型注入反模式提醒**：单样本下污染上下文与 KV cache，先做纯事后只读体检。
- **严守绝不修改 `vendor/dsh/` 铁律**：Cordis `buffer` exporter 默认阈值等上游行为仅在本仓常驻 exporter 承接，绝不碰子模块一字节。

---

## 验收标准

| 切片 | 命令 | 通过判据 | 红形态（必写负控） |
|---|---|---|---|
| **O1** | `pnpm test tests/host/observability.spec.ts` | ① 负控实证未设 `levels` 的 Cordis exporter 丢失 `warn(2)`，注册常驻 `levels:{default:2}` exporter 后捕获 `cabinet:*` warn/error，完成凭据脱敏、256 KiB 轮转与 fiber dispose 停写；② 6 类 `plugin:cabinet/*` 记录经 `appendPluginRecord` 落盘且 `ignorable:true`，零进入 `session.deriveMessages()`，在 `session/event` 重入栈与循环引用 `Error` 下 fail-safe 不抛错；③ `/cabinet-diagnostics` 输出含席位/在途派单/污点/记忆 rev/最近宿主日志；④ Headless（无 `commands`/`roster`）零 pending 启动 | `warn` 被吞、token 明文落盘、插件记录污染模型上下文、重入抛异常、或 Headless 挂起 |
| **O2** | `pnpm dsh --profile dev --patch tools/dev/overlays/debug.overlay.yml --dump-config` 与不加 `--patch` 对照 | 加 `--patch` 时组合输出含 `experimental-inspector`（`captureFetch:true`）、`session-inspector` 与 `ui-trajectory: disabled: false`；不加 `--patch` 时核心产品包零实验包（Gate 8 全绿） | overlay 无效、污染核心 `cordis.patch.yml` 或 Gate 8 报红 |
| **O3** | `pnpm test tests/host/session-diagnose.spec.ts` + 实跑 `pnpm diagnose --cabinet --json` | ① 纯逻辑单测覆盖跨席联邦串联、子代理树、`fork` 继承前缀跳过、指标总账、`plugin:cabinet/*` + `command/*` 提取、5 类 V3 反模式正反夹具与时间窗日志切片；② 对真实 dev home 会话 5 秒内产出合法 JSON 与人类可读现场还原报告，零触碰 `~/.dsh` | 跨席断链、重复计费、反模式漏报/误报、解码失败或越界读 `~/.dsh` |
| **收尾** | `pnpm check` + `pnpm export-dist` + `pnpm release-smoke` | 全仓 typecheck + build + test + verify 17/17 全绿，客户端行数 `0` 净增（如选 Q1-A），`git -C vendor/dsh status --porcelain` 为空 | 任一门禁红、或 `vendor/dsh` 有改动 |

---

## 关闭条件

- 用户完成 Q1–Q3 拍板并授权后，切片 `O1`–`O3` 全部落地、通过红→绿单测、真实 dev 会话诊断验证及 `pnpm check` / `pnpm release-smoke`；
- 同步更新 `docs/testing.md`（或运维排障指南）并在 `notes/implemented/` 产出原生可观测与多席诊断实现 Note；
- 完成 `审查：agent` 后翻 `status: 已结` / `可关闭：是` 并 `git mv` 归档至 `_backlog/_archive/settled_issues/`。

## 落地证据（2026-11-29 结案）

- **代码提交**：`b94b5f3`（O1–O3 主实现）、`c4a8fc3`（`start.sh` 裸 `--` 透传修复 + RFC 8878 多帧 Zstandard 解码）、`4a249de`（真实 DSH v4 `request/header` + `system/message` 对齐、Skippable Frame 与损坏尾帧容错、按轮防误报、`encodeBucketDir` 对齐 `projectKey` 与 `write-budget-ask` trace）。
- **单测与门禁**：`tests/host/observability.spec.ts`（3/3）与 `tests/host/session-diagnose.spec.ts`（3/3）全绿；`pnpm check`（`typecheck` 0 错、`test` 17 套件 / 91 通过、`verify` 17/17 通过，Gate 5 `vendor/dsh` 0 改动）、`pnpm export-dist`（14/14）与 `pnpm release-smoke`（8/8）全绿。
- **真机与盲审**：隔离 `dev` Web + `debug.overlay.yml` CDP 实证 `+` 面板注册 `/cabinet-diagnostics`，`pnpm diagnose --cabinet` 解包真机多帧 `.v4.jsonl.zstd` 准确还原 `turns=1 steps=1 hdrs=1 effort=low` 与原生 `plugin:cabinet/effort-override`；独立只读盲审复核裁决 **PASS (0 blockers)**。
- **正式实现笔记**：[2026-11-29-native-runtime-observability-and-diagnostics.md](../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md)。
