# Agent Note: 升级 DSH 0.2.2 架构边界与分发版本 0.3.0

Status: implemented

## Problem

将本仓钉住的上游 `vendor/dsh` 从 `dsh-v0.2.1-rc.5` 升级到 `dsh-v0.2.2-rc.5` 时，上游引入了六组不可逆的运行时与安全边界变化：

1. **宿主与运行期契约破坏性变更**：`system-prompt/assemble` 移除 `resolved.tools`（改为只读 `systemPrompt`）；`agent/request` 移出推理档位覆盖（改由 `agent.model.select()` 驱动）；`subagents.startActivation` 拍平外层 `request`；`ctx.tools.execute` 改为批处理 `ToolBatchInput`；`ctx.schedule` 升为 Host 级分页接口（`list`/`view`/`create`/`edit`，模型工具改为 `schedule_view` / `schedule_edit` + RFC 5545 `rrule`），且外部变更会向存活会话注入被动 `[SCHEDULE CHANGE]` 通知；`sessionProjections.stateOf()` 弃用。
2. **只读席位工具隐藏失效**：此前在三档预设内分别挂载 `tool-fs` 时，`agent.ctx.tools.restrict()` 无法屏蔽预设同作用域工具，只得借 `system-prompt/assemble` 过滤 `resolved.tools`；0.2.2 移除该字段后，必须回归 DSH 原生作用域机制。
3. **`web_fetch` SSRF 安全边界外移**：上游 `web-fetch-http` 明确允许回环、私网与云元数据地址，并要求宿主/插件自行在 `'tools/pre-execute'` 设立围栏；单纯在直连模式盲查 DNS 又会误杀开启 `HTTP_PROXY` / `HTTPS_PROXY`（如 Clash/Surge Fake-IP `198.18.0.0/15`）的桌面用户。
4. **0.2.2 新增默认面与幕僚台心智冲突**：`web-app` 新增 `ui-agent-team`（在输入框注入 `TeamModeToggle`，与本包「事项 + 隔离专席子代理」冲突）、`skill-office`（全局注入要求 Python/Shell 的办公脚本技能，污染无 Shell 档位）与 `base` 新增 `tool-agent-team`（会在 Headless 根平面暴露）。
5. **版本与运行期下限提升**：`dsh 0.2.2` 要求 Node `>=24.9.0` 且不向后兼容 0.2.1 宿主 API，必须通过显式 minor 升版与 `engines.dsh` 阻断旧版宿主误装。

## Decision

1. **分发包升版 `0.3.0` 与显式宿主门槛**：根与包 `package.json` 同步升至 `0.3.0`，锁定 `engines.node: ">=24.9.0"` 与 `engines.dsh: ">=0.2.2-rc.5 <0.3.0-0"`，不兼容 0.2.1 宿主。
2. **`tool-fs` 上移全局平面（`applyPatch: false`）**：从三档预设移除重复的 `tool-fs`，改为在 `cordis.patch.yml` 裸覆盖启用全局 `tool-fs`（`disabled: false, applyPatch: false`），并经 `agent.ctx.tools.restrict()` 与现有 `ctx.tools.schemas()` 求交实现只读席位写工具原生隐藏与 HMR 自动复原（与内置编程预设局部覆盖零冲突，保留 `fs-observation-policy` 上游默认关闭态）。
3. **推理档位、子代理与投影读取全面原生化**：
   - `roster-bridge.ts` 通过 `agent.model.select()` 同步 `reasoningEffort`（`maxTokens` 保留 `agent/request` 兜底），并将宿主发出的 `plugin:cabinet/effort-override` 事件与紧随的 `model/selection` 因果配对以防首次自动写入自锁后续席位配置修改，同时经 `service.ts` `onTurnIntentChange` 与席位更新路由即时切换；
   - `dispatch-coordinator.ts` 切换至拍平的 `subagents.startActivation`；
   - `roster-bridge.ts` 改用 `ctx.agentPresets.presetForSession(agent.session)`，`matter-coordinator.ts` 改用 `ctx.sessionProjections.checkpoint(live.session)`，彻底消除弃用 `sessionProjections.stateOf()` 警告。
4. **Host 级 `ctx.schedule` 原子改绑与被动通知识别**：
   - 新增 `src/host/schedule-helpers.ts` 统一分页拉取（`limit: 500` 直到 `total`，同时纳管 `active` 与 `paused` 非终态日程）、原地恢复/启停（`setScheduleActive`）与 `edit({ action: 'update', patch: { target } })` 原地改绑；席位 6 步轮转与工作台搬家优先原地改绑并保留 `ScheduleId`（失败自动回滚，无损兼容 0.2.1 v1 持久化 `schedule.json`）；
   - `morning-brief/SKILL.md` 与 `src/core` 工具清单同步迁移至 `schedule_view` / `schedule_edit` 与 RFC 5545 `rrule`；
   - `roster-bridge.ts` 在 `isAgentBusy` / `isSeatBusyWithUser` 中将上游外部编辑注入的被动 `[SCHEDULE CHANGE]` 通知识别为非忙碌，避免切换例程后误锁轮转或专事操作，同时仍将真实日程投递视为忙碌。
5. **双层代理兼容 `web_fetch` SSRF 防护**：
   - Layer 1（`packages/dsh-smart-assistant/src/core/ifc/ssrf.ts` 纯同步，挂入 `checkHardGuardSync` -> `'tools/pre-execute'` + `ctx.tools.guard`）：拦截非 `http(s)`、URL 内嵌凭据、`localhost`/`*.local`/`*.internal`/`*.home.arpa`/单段主机名，以及回环/RFC 1918/CGNAT/链路本地与云元数据/多播与测试基准保留段（含 `198.18.0.0/15`、TEST-NET）IPv4、IPv6、IPv4-mapped IPv6 与过渡前缀（NAT64 `64:ff9b::/96` & `64:ff9b:1::/48`、SIIT `::ffff:0:0:0/96`、6to4 `2002::/16`、Teredo `2001::/32`、文档段 `2001:db8::/32`）及十进制/十六进制/八进制混淆；
   - Layer 2（`ifc-hooks.ts` 异步 `'tools/pre-execute'`）：仅在未配置 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` 直连环境下执行 `dns.lookup(..., { all: true })` 并拦截解析至私网/回环的 DNS 重绑定域名；代理模式下跳过 Layer 2 DNS 预查以免误伤 Fake-IP，同时 Layer 1 字面私网拦截继续生效。
6. **0.2.2 新面显式取舍与 Gate 8 同步**：
   - `cordis.patch.yml` 显式禁用 `ui-agent-team`、`skill-office` 与 `permission`（防止禁用 `ui-permission` 后宿主 `/permission` 斜杠命令仍泄漏至输入栏菜单；保留 `office-kit` 右栏文档预览、`ui-context-menu`、`ui-file-actions`、`ui-file-drag`、`message-quotes`、`deliverable-file-references`、`ui-account-notifications`、`mcp-manager`）；
   - `headless.patch.yml` 同步禁用 `tool-agent-team`（`dev-task` 直接消费同一正本）；
   - `checks/gates/composition.ts` 将旧禁用项 `@deepseek-ai/dsh-office-to-pdf` 替换为 `@deepseek-ai/dsh-office-kit` 与 `@deepseek-ai/dsh-skill-office`，并把 `tool-agent-team` 纳入 Headless 必禁清单。

## Alternatives considered

- **在 `0.2.x` 中双版本兼容 DSH 0.2.1 与 0.2.2**：需同时维护两套 `ctx.schedule`、`tools.execute`、`startActivation`、`resolved.tools` 探测分支与两套金样矩阵，复杂度高且无法利用 `engines.dsh` 的硬约束，故否决并直接切 `0.3.0`。
- **继续保留三档独立 `tool-fs` 并在 `verify-tool.ts` 做拦截而不隐藏工具 schema**：模型仍会看到 `write`/`edit` 并反复尝试调用再被拒，消耗 token 且劣化体验；上移全局 `tool-fs` 后利用原生 `tools.restrict()` 从线协议彻底隐藏写工具，且实证不与内置编程预设冲突。
- **在所有网络环境下强制启用 Layer 2 `dns.lookup` 拦截**：会导致本地开启 Clash/Surge 代理（返回 `198.18.0.0/15` 或本地代理 DNS）的用户无法使用 `web_fetch`；按代理环境变量分层兼顾了直连防 DNS 重绑定与代理可用性。
- **在 `cordis.patch.yml` 保留 `skill-office` 或 `ui-agent-team`**：`skill-office` 会向无 Shell 的 `cabinet-general` / `cabinet-external` / `cabinet-sealed` 注入依赖 Python/Bash 的脚本指令造成幻觉失败；`ui-agent-team` 会引入与「事项 + 专席子代理」重叠的第二套编排开关。

## Consequences

- **收益**：完整接入 DSH 0.2.2 能力底座（含原生文档预览 `office-kit`、原生 `tools.restrict` 写工具隐藏、原地无损日程轮转、`rrule` 定时与零弃用日志），补齐 `web_fetch` 双层 SSRF 边界，并经 Gate 8 与五级插件测试台阶固化防回退护栏。
- **代价与维护义务**：用户必须运行 DSH `>=0.2.2-rc.5 <0.3.0-0` 与 Node `>=24.9.0`；后续若上游调整 `web-fetch-http`、`tool-fs` 或 `ui-agent-team` 插件 ID，Gate 8 与 `cabinet-composition.spec.ts` 会立即报警并要求同步复核；[显性蓝图与原生裁剪 Note](2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) 中关于 `system-prompt/assemble` 裁剪 Preset 自有写工具的历史事实已由本文全球 `tool-fs` 上移方案取代。

## Verification

- Rung 1–4：`tests/host/cabinet-host-hmr-safety.spec.ts`、`tests/host/cabinet-composition.spec.ts`、`tests/host/observability.spec.ts`、`tests/host/security-tool-matrix.spec.ts`、`tests/host/skill-and-form-schema-parity.spec.ts`、`tests/checks/v2-gates.test.ts`。
- Rung 5：`tests/host/prompt-and-schema-snapshot.spec.ts`、`tests/host/scenario-transcript.spec.ts`（双次刷新零 diff 不动点）。
- 全量门禁与发布验收：`pnpm check`、`pnpm release-smoke`、`pnpm upgrade-smoke`、`pnpm web-install-smoke`、`pnpm cdp:journeys`、`pnpm walk:dirty`。

## Related

- 后续版本边界的现行记录：[升级 DSH 0.3.0 架构边界、测试基线与分发版本 0.4.0](2026-12-15-dsh-030-migration-and-boundaries.md)（部分取代本文的当前支持版本与升级门槛事实；本文保留 0.2.2 迁移决策本身）。
