---
status: 已结
opened: 2026-12-05
---

# 推敲：跨 DSH 插件仓通用的「开发对话 ↔ 运行态插件 Tab」现场定位工具与契约

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — `pnpm typecheck`、`pnpm test`（427/427，含 `tests/checks/dev-tab-probe.test.mjs`）、`pnpm verify`（17/17）、`pnpm start -- --fresh`、`pnpm diagnose --live` 与无头 Chrome CDP 实机闭环全绿
> 授权来源：用户于 2026-12-05 明确批准按本仓研发流程陆续落地本卡与关联锁修复卡。

**问题与期望结果：** 同机并行开发多个（当前 4 个）DSH 插件时，开发者在日用宿主（左 Tab）与各仓库通过 `pnpm start` 启动的运行态插件 Web UI（右 Tab）之间高频切换协作。一旦用户在右 Tab 操作遇到报错弹窗（如「当前会话已被占用」）、前端 Toast、API 异常或界面异常并切回左 Tab 询问「刚才那边发生了什么」，Agent 缺乏一条跨仓通用、无需手拼十余条 shell 命令即可 1 秒读清现场的手段。期望先沉淀一套**不绑定具体插件业务、不改 `vendor/dsh`、可直接被其他 DSH 插件仓借鉴复用**的双端约定与定位工具，让任意插件仓内的 Agent 都能瞬间锁定「自己启动的那个运行态插件实例、锁状态、当前对话上下文及刚发生的前端/后端故障」。
**当前情况：** 已完成全部三切片落地与实机验证：[`tools/dev/dev-probe-core.mjs`](../../../tools/dev/dev-probe-core.mjs) + [`tools/dev/dev-tab-probe.mjs`](../../../tools/dev/dev-tab-probe.mjs)（`pnpm dev:probe` / `pnpm diagnose --live`）、本仓语义适配器 [`tools/dev/dev-probe-adapter.mjs`](../../../tools/dev/dev-probe-adapter.mjs)、独立零依赖 dev-only 黑匣子插件 [`tools/dev/dev-tab-diag/`](../../../tools/dev/dev-tab-diag/package.json)（通过 `tools/dev/setup.sh` + `tools/dev/overlays/profile-patch-dev.yml` 仅开发态挂载，零改 `vendor/dsh/` 且零增 `src/client/` 行数）、以及开发技能 [`.agents/skills/dev-tab-diagnose/SKILL.md`](../../../.agents/skills/dev-tab-diagnose/SKILL.md)。
**未决问题：** 无（待用户决定何时将同款 `tools/dev/dev-tab-diag/` + `dev-probe-core.mjs` 模板复制到其余 3 个并行插件仓）。
**下一步：** 结卡归档。

## 已知与未决

- **历史 ADR 与否决边界核对**（三步找法）：
  - 已查 [`docs/guides/run-ops.md`](../../../docs/guides/run-ops.md)、[`docs/policy.md`](../../../docs/policy.md)、[2026-11-29 原生运行态留痕 Note](../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md)、[2026-12-03 runtime 布局 Note](../../../notes/implemented/process/2026-12-03-runtime-layout-and-sweep-governance.md)、[`notes/rejected/`](../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../triggers.md)。
  - 关键既定约束：① 绝不修改 `vendor/dsh/`（Gate 5）；② 实验/调试工具严禁进核心 `cordis.patch.yml`（Gate 8），只能走 dev overlay 或 `tools/dev/` + `probes/`；③ 双 home 铁律（Gate 9）——探针默认只看当前仓库隔离 dev home（如 `runtime/harness-home`），永不隐式读 `~/.dsh`；④ 生产客户端逻辑代码受 Gate 7b `<= 3,000` 行硬预算约束，浏览器侧黑匣子代码不得挤占生产包（最终落在独立零依赖包 `tools/dev/dev-tab-diag/`，生产客户端代码净增 0 行）；⑤ 零重型第三方依赖与第二事实源。
- **调研依据**：[261205-cross-plugin-dev-bridge-convention.md](../research/261205-live-dev-tab-incident-observability/261205-cross-plugin-dev-bridge-convention.md) · [261205-incident-forensics-and-tooling-gaps.md](../research/261205-live-dev-tab-incident-observability/261205-incident-forensics-and-tooling-gaps.md)

## 方案与取舍

1. **三件套通用约定（核心逻辑零绑定 `dsh-smart-assistant` 业务词汇）**：
   - **工作区实例发现契约**：统一 `runtime/state/start/instance-*.json` 字段（`repoRoot`、`pluginName`、`profile`、`home`、`url`、`pid`、`startedAt`），配合沙箱安全的活态校验（不依赖受限 `/bin/ps`）。
   - **通用现场一键探针（`dev-tab-probe` / `pnpm diagnose --live [--json]`）**：通用核只依赖 Node + DSH 标准目录布局（`DSH_HOME/sessions/**/session.lock`、`session_projcache`、`session.v4.jsonl.zstd`、`logs/`、`runtime/state/start/`），输出：① 账本 vs 真实活进程对照（标红账本外幽灵进程）；② 全部 `session.lock` 持锁 PID 与冲突标记；③ 活实例 HTTP 黑匣子快照；④ 最近活跃会话与服务日志时间窗；⑤ 可选仓内适配器钩子（本仓用于把 `sessionId` 翻译成席位/专事名，其余 3 仓无钩子也可 100% 通用工作）。
   - **dev-only 浏览器 ↔ 宿主黑匣子侧挂模块（仅开发态 overlay 挂载）**：捕获前端 Toast（含经 `MutationObserver` 捕获的 `vendor/dsh` 原生 `role="alert"` 弹框文本）、非 2xx 请求、`window.error`/`unhandledrejection` 与当前 `sessionId`/路径，通过轻量端点写入 Host 环形缓冲与 `<DSH_HOME>/logs/dev-blackbox.jsonl`，并在 Tab 标题附加 `[<plugin> :<port>]` 身份标签。
2. **取舍**：
   - 放弃「直接用 CDP 接管用户日常 Chrome Tab」路线：常规用户浏览器未开远程调试端口，安全边界不可靠，且在多 Tab 并存时更易误判；改为「服务端锁/进程全景 + dev-only 客户端黑匣子主动回传」。
   - 放弃「把探测脚本写死成 cabinet 专用」：把通用核与可选插件语义映射拆开，先在本仓验证后即可整包/整模板复用到另外 3 个并行插件仓，并配一份通用 Agent Skill 约定调用入口。

## 验收标准

| 行为（Behavior） | 分类 | 前置条件与输入 | 通过/失败信号（Pass/Fail） | 异常/恢复路径（Negative/Recovery） | 证据归属（Evidence Owner） | 人工裁决 |
|---|---|---|---|---|---|---|
| 按仓库工作区精准定位本仓运行态实例并识别幽灵进程 | Deterministic logic | 同机存在其他目录 DSH 进程 + 本仓活实例与账本外残留进程 | `--live --json` 仅报告本仓 `dshHome` 下进程，准确区分「账本实例」与「幽灵进程」，不跨仓误抓其他插件或 `~/.dsh` | 当账本缺失或进程已退出时，仍能扫描活锁与磁盘日志并显式标出状态，不静默返回空成功 | `probes/diagnose/` 单测 + 真实隔离 temp home 夹具 | 无 |
| `session.lock` 持锁归属与锁冲突即时识别 | Deterministic logic | 一会话目录存在 `session.lock` 且由与当前账本不同的进程持有写锁 | 输出中该 `sessionId` 明确标红 `LOCK CONTENTION` 及持锁 PID / 端口 / 对应会话标题 | 若 `lsof` 不可用或无锁文件，显式降级标注原因而非谎报「无锁冲突」 | `tests/host/` 或 `tests/checks/` 隔离锁进程测试 | 无 |
| 通用核与插件语义解耦（可移植到其他 DSH 插件仓） | Orchestration | 提供一个无 `cabinet.yaml` / `matters.json` 的纯通用 DSH home 夹具 | `dev-tab-probe` / `--live` 零报错完成进程、端口、锁、黑匣子与通用会话摘要输出 | 缺少可选插件适配器时不抛错、不硬编码席位或业务词 | `tests/` 纯通用 DSH home 测试用例 | 审阅结构是否易于复制到另外 3 个仓 |
| 浏览器 Tab 故障黑匣子捕获与跨进程回读 | Orchestration | dev overlay 启用下在测试页触发 Toast 弹窗 / 非 2xx 请求 / JS 异常 | Host 只读快照接口与 `<DSH_HOME>/logs/dev-blackbox.jsonl` 均记录该事件原文、时间与当前 `sessionId`，且 token/密钥已脱敏；核心 `cordis.patch.yml` 保持零实验包 | 当 Host 未启用该端点或离线时，前端静默降级不抛未捕获异常阻塞正常对话；`pnpm verify` Gate 7b/8/9/11 全绿 | CDP 无头真栈测试（`probes/cdp/`）+ `pnpm verify` | 确认 Tab `[<plugin> :<port>]` 标识与默认挂载方式 |

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | 通用实例发现与活态全景探针（`tools/dev/dev-probe-core.mjs` + `tools/dev/dev-tab-probe.mjs` + `pnpm diagnose --live` + 可选仓内适配器 `dev-probe-adapter.mjs`） | 已完成 | `pnpm dev:probe` 实机直抓 `85389` vs `8869` 现场；`tests/checks/dev-tab-probe.test.mjs` 通用无 cabinet 夹具全绿 |
| S2 | 通用 dev-only 黑匣子侧挂插件（`tools/dev/dev-tab-diag/`，零业务耦合，通过 `setup.sh` + `profile-patch-dev.yml` 仅开发态挂载，提供 `[dev:<port>]` 标题与 `/api/dev-diag/{event,snapshot}` + `dev-blackbox.jsonl`） | 已完成 | `pnpm start -- --fresh` 实测挂载进 boot graph（66 entries）；无头 Chrome CDP 验证 `[dev:59251]` + `role="alert"` 捕获并由 `pnpm diagnose --live` 即时回显 |
| S3 | 文档、通用诊断 Skill 与全套门禁验证（`.agents/skills/dev-tab-diagnose/SKILL.md`、`docs/guides/run-ops.md`、`docs/reference/commands.md`、`tools/dev/README.md`、`probes/diagnose/README.md`） | 已完成 | `pnpm typecheck`、`pnpm test`（427/427）、`pnpm verify`（17/17）全绿 |

## 关闭条件

- 完成方案边界拍板并翻 `待落地`；按上述验收标准交付通用工具 MVP、测试与对应使用约定（及可跨仓借鉴的文档/Skill），所有验证命令真实全绿后，记 `审查：` 与 `去向：` 并按归档流程关闭。
