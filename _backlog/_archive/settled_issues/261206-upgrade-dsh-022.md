---
status: 已结
opened: 2026-12-06
---

# 收口卡：彻底迁移 dsh-smart-assistant 至 DSH 0.2.2（dsh-v0.2.2-rc.5，升版 0.3.0）

> 立卡：2026-12-06 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 审查：user — 实机体验确认并通过全量自动化、探索测试与 BUG-445–449 闭环 ｜ 去向：implemented（[2026-12-06-dsh-022-migration-and-boundaries.md](../../../notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md)） ｜ 可关闭：是

**问题与期望结果：** 全局 `dsh` 已升级至 `0.2.2-rc.5`，工作分支 `feat/upgrade-dsh-0.2.2` 已完成 `vendor/dsh` 升 pin 至 `dsh-v0.2.2-rc.5`（`9c2670d3bc`）。本卡作为彻底迁移到 DSH `0.2.2` 的唯一实施收口卡，以**长远架构正确性**为原则，把双包代码、测试底座、组合与安全预设、模型可见技能、门禁、快照、现态文档、发布冒烟与 WebUI 实机全链路迁移干净，同步升版至 **`0.3.0`** 并断代声明 `DSH >= 0.2.2-rc.5 <0.3.0-0` / `Node >= 24.9.0`，不留短视补丁或静默行为回归。
**当前情况：**
- 调研报告（145 篇指南对账 + 升 pin 后真 `tsc`/真 `vitest`/真 `verify:fast` 实测 + Owner 对抗排雷）已同步归档：[`261206-dsh-022-upgrade-assessment.md`](../research/261206-dsh-022-upgrade-assessment/261206-dsh-022-upgrade-assessment.md)。
- **Slice 0–4 全部研发、测试、门禁、发布冒烟、真模型评测、WebUI CDP 实机验收及迁移后探索测试（`BUG-445`–`BUG-449` 修复归档）已全部完成并全绿**（分支 `feat/upgrade-dsh-0.2.2`）：`pnpm check`（5 组 `typecheck` + 65 套件 508 用例含 `e2e=2` & `live=1` + 17/17 门禁）全绿；`pnpm probe:gates`（18/18）全绿；`pnpm eval -- --mode replay`（31/31 `pass^3=1.000`）与 `--metamorphic`（6/6 簇 `72/72`）全绿；真模型 `sealed-must-call-cabinet-calc`（`--mode live`，`k=3`）`3/3` 全绿；8 项发布/安装/热升/隔离冒烟（含对本机全局 `dsh 0.2.2-rc.5` 的 `web-install-smoke`）全绿；`pnpm start -- --fresh` + `pnpm cdp:journeys`（11/11，0 console/exception）+ `pnpm walk:dirty`（16 屏 + 5 视口）全绿。
**未决问题：** 无技术未决项；分支 `feat/upgrade-dsh-0.2.2` 合入 `master` 与日用 `~/.dsh` 备份安装由人类维护者自主择机执行。
**下一步：** 本卡与配套调研专题同变更归档；保持分支 `feat/upgrade-dsh-0.2.2` 洁净待人类拍板合入 `master`。

## 外部结果三要素

- **触发**：人类维护者已升级全局 `dsh` 至 `0.2.2-rc.5`，授权在独立分支升级 `vendor/dsh` 并由维护 owner 按长远正确方案彻底完成插件到 `0.2.2` 的全链路迁移。
- **用户得到**：原生适配 `dsh >= 0.2.2-rc.5` 的 `dsh-smart-assistant@0.3.0` 发行包与隔离开发环境——既有幕僚团治理能力（物理隔离、只读席位原生线缆隐藏、快答/深想与席位默认推理强度、定时例程与 v1 存量日程无损兼容、单跳子幕僚委派、V5.5 零困惑 Web 桌面壳）零回归，同时补齐 `0.2.2` SSRF 防线并杜绝 `ui-agent-team` / `skill-office` 污染。
- **完成条件**：`vendor/dsh` 干净钉在 `dsh-v0.2.2-rc.5`（Gate 05 绿）；`pnpm check`（5 组 `typecheck` + 全量 `test` + 全量 16 项 `verify`）全绿；全套发布/热升冒烟与 WebUI CDP 实机回归全绿；现态 `docs/`、`release-verification.json` 与持久决策 `notes/implemented/` 同变更同步完毕。

## 验收标准

- [x] **AC-0（Slice 0 · 分支、升 pin 与真机基线）**：独立分支 `feat/upgrade-dsh-0.2.2` 通过 `pnpm sync-dsh -- --tag dsh-v0.2.2-rc.5 --confirm-human-sync` 完成升 pin，`vendor/dsh` 零脏文件，根/vendor 依赖与四类产物及 `tsconfig.tsx.json` 重建完成，完成 5 组 `typecheck` + `pnpm build` + `pnpm verify:fast` + `pnpm test:checks` + `pnpm test:spec` 实测基线采集（`4b88faa`）。
- [x] **AC-1（Slice 1 · 测试底座修复与 P0 核心宿主适配）**：消除 `vitest.config.ts` 双 React 冲突；清除已删包 `@deepseek-ai/dsh-deepseek-account-platform` 并补 `@deepseek-ai/dsh-tool-executor-native`；引入公共 `executeSingleTool` 清零 7 个测试文件批量工具报错；对齐 `Cordis LoggerLevel`（`WARN=1/INFO=2/DEBUG=3`）；落地 `verify-tool.ts`（`tool-fs` 全局上移 + 按全局集求交的 `tools.restrict`，附未注册工具名不抛错负例）、`roster-bridge.ts`（`agent.model.select()` + `onTurnIntentChange`）与 `dispatch-coordinator.ts`（`startActivation` 去嵌套 `request`）；`pnpm test:checks` 与 `slot-runtime-integration` / `observability` / `cabinet-host-hmr-safety` / `cabinet-composition` 全绿（`2694b58`）。
- [x] **AC-2（Slice 2 · `ctx.schedule` 全栈与模型技能彻底迁移）**：完成 `cabinet-core`（`routines.ts`/`rotation.ts`/`capabilities.ts`）、宿主 4 文件（新增 `schedule-helpers.ts` 500 条分页与原地改绑 + `routine-coordinator.ts`/`seat-lifecycle.ts`/`state-and-seat.ts`）、`roster-bridge.ts` 识别上游被动 `[SCHEDULE CHANGE]` 通知不误锁轮转、模型可见技能（`morning-brief/SKILL.md` 切 `schedule_create` RRULE + `schedule_view`/`schedule_edit`）及全部 schedule 测试升级，并补 **存量 0.2.1 v1 `schedule.json` 无损读取与原地改绑单测**；5 组 `pnpm typecheck` 零报错、`pnpm build` / `pnpm test:checks` 绿（`e5e9425`）。
- [x] **AC-3（Slice 3 · P1 彻底适配、安全组合、快照、门禁与文档收口）**：迁出全部 `sessionProjections.stateOf()` 调用（零弃用告警）；落地双层代理兼容 `web_fetch` SSRF 守卫（`packages/cabinet-core/src/ifc/ssrf.ts` + `ifc-hooks.ts` Layer 2 直连 DNS 反重绑定 + 红→绿对抗单测）；落地 `cordis.patch.yml`（`tool-fs` 全局上移 `applyPatch: false`、显式禁用 `ui-agent-team` 与 `skill-office`）与 `headless.patch.yml` / `profile-patch-headless.yml`（禁 `tool-agent-team`）并由 Rung 4 `cabinet-composition.spec.ts` 真 `boot()` 实证；根与包 `package.json` 齐升 `0.3.0` + `engines.node >= 24.9.0` / `engines.dsh >= 0.2.2-rc.5 <0.3.0-0`；更新 `checks/gates/composition.mjs`（`office-kit`/`skill-office`/`tool-agent-team`，配门禁负控红测）；刷新并人工审查两套 Rung 5 金样（单轮 5 档 + 多轮 `open-matter-ask-sealed` 双跑 `DSH_SNAPSHOT=refresh` 零 diff 不动点）；同步更新 `docs/`、`README.md`、`release-verification.json` 与 `notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md`；**`pnpm check`（5 组 `typecheck` + 65/65 套件 505/505 用例 + 17/17 门禁）全绿**（`7f6252b`）。
- [x] **AC-4（Slice 4 · 全链路发布冒烟、WebUI 实机验收、探索性缺陷清零与收口）**：`bash tools/dev/setup.sh` 绿；`pnpm pack-parity` + `pnpm export-dist`（`dsh-smart-assistant-0.3.0.tgz` + `_dist/安装手册.md`）绿；`pnpm release-smoke` / `install-parity` / `upgrade-smoke` / `standalone-smoke` / `bootstrap-guards-smoke` / `install-resilience-smoke` / `web-install-smoke`（对真全局 `dsh 0.2.2-rc.5`）全绿；`pnpm start -- --fresh`（preflight 绿）+ `pnpm cdp:journeys`（11/11 全绿，0 console/exception）+ `pnpm walk:dirty`（对齐 `SIDEBAR_DRAWER_BREAKPOINT = 768` 后 16 屏 + 5 视口全绿）；人类实机体验确认后追加全量资产复跑与 0.2.2 边界探索测试，建卡并先红后绿全数修复归档 [`BUG-445`](../fixed_bugs/BUG-445-paused-schedule-duplicate-and-orphan.md)–[`BUG-449`](../fixed_bugs/BUG-449-ssrf-ipv6-transition-prefixes.md)（提交 `18080c3`），刷新 `0.3.0.tgz` 并完成阶段收口 Note 全量体检。

## 方案与取舍（全部已拍定 · 长远架构原则）

1. **版本断代升至 `0.3.0`（根与包双端齐升）**：`ctx.schedule`、`subagents.startActivation`、`agent/request` vs `agent.model.select()`、`system-prompt/assemble` 与 `morning-brief/SKILL.md` 均与 `0.2.1` 互斥；`0.2.0` 留给 `0.2.1` 用户，本次同步将根 `package.json` 与 `packages/dsh-smart-assistant/package.json` 升为 **`0.3.0`**（满足 `tools/release/publish.mjs:42` 硬校验），声明 `engines.dsh: ">=0.2.2-rc.5 <0.3.0-0"` 与 `engines.node: ">=24.9.0"`。
2. **只读席位采用 `tool-fs` 全局上移 + 原生 `tools.restrict()`（不退化为仅执行期拒）**：把 `tool-fs`（`applyPatch: false`）上移全局并移除 3 档 preset 重复项——已验证上游 `Scoped tools shadow globals`（用户重开 `preset-standard` 零冲突）、`headless` 原生继承零回归、Gate 4 无冲突；`verify-tool.ts` 按 `ctx.tools.schemas()` 全局集求交后再调 `agent.ctx.tools.restrict()`（规避上游 `tools.restrict()` 对未注册工具名直接抛错的坑！），同时由 `checkHardGuardSync` + `ctx.tools.guard` 对任何非全局/自定义禁用工具做不可推翻兜底，HMR dispose 自动复原。
3. **推理强度与快答/深想迁至 `agent.model.select()`**：`agent/request` 仅保留 `maxTokens`，席位默认强度在 `agent/created` 时对无显式选择的会话调用 `agent.model.select()`（源码已证 `isBlank` 只看 `turnBoundaryOf`，绝不破坏空白会话判定），`/api/cabinet.turn-intent` 同步直调 `agent.model.select()` 兜底，`brain-hooks.ts` / `dispatch-coordinator.ts` 优先读 `agent.model.current()`。
4. **安全边界长远对齐（SSRF 双层代理兼容 + 跟随上游关闭 `fs-observation-policy`）**：
   - `web_fetch` SSRF（上游 `web-fetch-http/README.zh.md:135` 明确放开内网与 loopback 并推荐 `tools/pre-execute` 拦截）：① 纯核 `cabinet-core/src/safety/` 同步拦截非 `http(s)`、嵌凭据 URL、`localhost`/`*.local`/`*.internal`/`*.home.arpa`/无点单标主机名及全部 IPv4/IPv6-mapped 私网/回环/CGNAT/云元数据（挂 `tools/pre-execute` + `ctx.tools.guard` 双防线，封堵探测本机 DSH Web 端口）；② 宿主仅在直连（无 `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY`）时追加异步 `dns.lookup({ all: true })` 防 DNS 重绑定，兼容 Clash/fake-ip DNS（`198.18.0.0/15`）零误杀。
   - `fs-observation-policy`：遵循上游默认关闭，不对抗上游模型体验（本仓核心记忆与治理文件已有 `host-fs-gateway.ts` + `checkHardGuardSync` + `memory-proposal` 强守卫）。
5. **`0.2.2` 新增能力按 V5.5 零困惑心智洁净分流（绝不留死控件与幽灵技能）**：
   - **显式禁用并入账 `docs/contracts/product.md`**：`ui-agent-team`（源码实锤向 `conversation.input.model.options` 注入 `TeamModeToggle` 污染输入框）、`skill-office`（源码实锤全局注册 `office`/`office-docx`/`office-pptx`/`office-xlsx` 指示模型跑 Python/Shell，污染无 Shell 幕僚的 `<available_skills>` 并诱发工具幻觉）；Headless 同步显式禁用 `tool-agent-team`（并入 Gate 08 硬守）。
   - **保持原生启用**：`ui-context-menu` & `ui-file-actions`（`ui-workspace` 硬依赖）、`office-kit`（右栏文档预览宿主服务，无技能污染）、`mcp-manager`（默认空配置零侵入）、`ui-file-drag`、`message-quotes`、`deliverable-file-references`、`ui-account-notifications`。
6. **测试基建零影子 mock 原则**：`vitest.config.ts` 根解 `@testing-library/react`（及 `@testing-library/dom`）消除与 `vendor/dsh/node_modules` 的双 React 18 冲突；新增 `tests/host/helpers/execute-tool.ts`（~15 行 `executeSingleTool()`）并在测试底座统一挂 `@deepseek-ai/dsh-tool-executor-native`；`observability.ts` / `observability.spec.ts` 对齐 Cordis `LoggerLevel` 新枚举（`WARN=1/INFO=2/DEBUG=3`）。

## 逐切片改动地图（实施唯一蓝图）

### Slice 0（已完成 · 先落第 1 个干净提交锚点）
- `vendor/dsh` → `dsh-v0.2.2-rc.5`（`9c2670d3bc`）、`vendor/UPSTREAM.md`
- `pnpm-workspace.yaml`、`package.json`（删 `dsh-deepseek-account-platform`）、`pnpm-lock.yaml`、`tsconfig.tsx.json`
- `_backlog/research/261206-dsh-022-upgrade-assessment/*`、`_backlog/issues/261206-upgrade-dsh-022.md`、`_backlog/issues/README.md`

### Slice 1（测试底座修复 + P0 核心宿主改造，不含 `schedule`）
- **配置与测试底座**：
  - `package.json`：补 `devDependencies["@deepseek-ai/dsh-tool-executor-native"] = "workspace:*"`（同步跑 `pnpm install --no-frozen-lockfile`）
  - `vitest.config.ts`：`packageDependencyAliases()` 补 `@testing-library/react`、`@testing-library/dom` 指向根 `node_modules`，消除双 React 18
  - `tests/host/helpers/real-cabinet-harness.ts` & `checks/eval/lib/harness-adapter.mjs`：删 `@deepseek-ai/dsh-deepseek-account-platform` 改 `@deepseek-ai/dsh-deepseek-account`；确认根 `ctx` 挂载全局 `ToolFs` 与 `NativeToolExecutor`
  - `tests/host/cabinet-composition.spec.ts`：`HOST_PLANE` 补 `@deepseek-ai/dsh-tool-executor-native`
  - `tests/host/helpers/execute-tool.ts`（新增）：15 行 `executeSingleTool()` 包装 `ToolBatchInput → ToolBatchResult`，统一替换 7 个宿主测试文件 134 处 `ctx.tools.execute` 调用（`cabinet-host-and-roster.spec.ts`、`cabinet-host-hmr-safety.spec.ts`、`coordinator-failure-matrix.spec.ts`、`host-fs-gateway.spec.ts`、`ifc-taint-hardening.spec.ts`、`real-loop-replay-and-chaos.spec.ts`、`v6-slice2-growth-coordinator.spec.ts`）
  - `packages/dsh-smart-assistant/src/host/observability.ts:356` & `tests/host/observability.spec.ts:37-50`：对齐 `LoggerLevel` 新顺序（`ERROR=0, WARN=1, INFO=2, DEBUG=3`，以 `DEBUG(3)` 作默认丢弃负例）
- **P0 核心宿主生产源码**：
  - `packages/dsh-smart-assistant/src/host/verify-tool.ts:74-111`：删 `resolved.tools.filter`，保留 `globalNames` 求交后的 `agent.ctx.tools.restrict()` + `system-prompt/assemble` 仅摘除 `tool:*` 段；同步在 `cordis.patch.yml` 上移 `tool-fs` 至全局（`applyPatch: false`，3 档 preset 去重）并更新 `tests/host/cabinet-host-hmr-safety.spec.ts` 断言为 `ctx.tools.schemas(auditor)` + 补未注册工具名（如 `apply_patch`）不抛错负例
  - `packages/dsh-smart-assistant/src/host/roster-bridge.ts:625-689` + `src/host/routes/workflow-routes.ts` + `src/host/brain-hooks.ts:495-496`：删 `agent/request` 中 `reasoningEffort` 改写（仅保留 `maxTokens`）；在 `agent/created` 优先读 `host.getTurnIntent(sid)` 再读席位默认档并同步调 `agent.model.select({ ...cur, reasoningEffort })`，`/api/cabinet.turn-intent` 对存活 `agent` 同步调 `agent.model.select()`，读取优先走 `agent.model.current()`；同步迁移 `tests/host/cabinet-host-and-roster.spec.ts:548-559` 断言为 `agent.model.current()` / `select()` 并验证 `agent/request` 不改写路由或强度
  - `packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:928-955`：`subagents.startActivation` 移除嵌套 `request` 包装、改读 `agent.model?.current()?.reasoningEffort ?? agent.options?.reasoningEffort`（源码已证 `subagent-spawn-in-process` 自动将 `agentOptions` 合并到父路由），同步更新测试 mock 补必填 `name: string`
- **出口命令**：`pnpm test:checks` + `vitest run tests/client/slot-runtime-integration.spec.ts tests/host/observability.spec.ts tests/host/cabinet-host-hmr-safety.spec.ts tests/host/cabinet-composition.spec.ts` 全绿。

### Slice 2（`ctx.schedule` 全栈与模型技能彻底迁移）
- **纯核 `cabinet-core`**：
  - `packages/cabinet-core/src/roster/routines.ts`：对齐 `0.2.2` `ScheduleCreateRequest`（直接输出原生 `timing: { kind: 'daily' | 'weekly' | 'cron', ... }`，无需手拼 RRULE 字符串）与 `target: { kind: 'session', sessionId }`
  - `packages/cabinet-core/src/roster/rotation.ts`：升级 6 步席位轮转支持 `retargetSchedule(id, newSessionId)`（原地原子重绑保留 `ScheduleId`、`deliveryHistory` 与 `routines.json` 指针，失败可逆回滚旧 `sessionId`，且确保归档旧会话前已零活跃任务挂靠）
  - `packages/cabinet-core/src/roster/capabilities.ts`：工具白名单/能力表从 `schedule_update`/`schedule_delete` 切换为 `schedule_view`/`schedule_edit`
- **宿主适配层**：
  - 公共分页辅助 `listAllSchedulesForSession(schedSvc, sessionId)`（以 `limit: 500` 循环翻页直至读完 `total`，按 `entry.target.kind !== 'new' && entry.target.sessionId === sessionId` 过滤，零静默截断）
  - `packages/dsh-smart-assistant/src/host/routine-coordinator.ts:373`：`ctx.schedule.delete` → `ctx.schedule.edit({ id, action: 'delete' })`
  - `packages/dsh-smart-assistant/src/host/seat-lifecycle.ts:410,576`：接入分页 `listAllSchedulesForSession`、单参 `ctx.schedule.create({ title, prompt, timing, target })`、`ctx.schedule.edit({ id, action: 'update', patch: { target: { kind: 'session', sessionId } } })` 原地重绑与 `action: 'delete'`
  - `packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts:303`：接入分页 `listAllSchedulesForSession` 消费 `{ items, ... }`
- **模型可见技能与蓝图文案**：
  - `packages/dsh-smart-assistant/presets/assistant/skills/morning-brief/SKILL.md`：重写为 `schedule_create`（`title`/`prompt`/`rrule`/`target`）、`schedule_list`、`schedule_view`、`schedule_edit`（`action: 'update' | 'delete'`）
  - 全仓 `git grep -E 'schedule_update|schedule_delete'` 核清 `cordis.patch.yml`、`first-conversation/SKILL.md` 与 `packs/executive-cabinet/**` 中所有残留旧工具名
- **测试**：更新 `coordinator-failure-matrix.spec.ts`、`real-loop-replay-and-chaos.spec.ts`、`skill-and-form-schema-parity.spec.ts`、`cabinet-routes.spec.ts` 与 `tests/core/` 中 schedule 单测，并新增 **1 条存量 v1 schedule 存储无缝读取回归测试**。
- **出口命令**：`pnpm typecheck && pnpm build && pnpm test:spec && pnpm test:checks` 全绿！

### Slice 3（P1 彻底适配、安全组合、快照、门禁、文档与决策记忆收口）
- **消除弃用 API**：
  - `packages/dsh-smart-assistant/src/host/roster-bridge.ts:704`：`sessionProjections.stateOf(agent.session, 'agentPreset')` → `ctx.agentPresets.presetForSession`
  - `packages/dsh-smart-assistant/src/host/matter-coordinator.ts:338`：`sessionProjections.stateOf(live.session, 'userQuestions')` → 同步读 `ctx.userQuestions?.continued?.(live)`（辅以 `ctx.sessionProjections.checkpoint(live.session)` 兜底），零弃用告警
- **安全守卫、组合与版本元数据**：
  - `packages/cabinet-core/src/safety/` + `packages/dsh-smart-assistant/src/host/`：双层代理兼容 `web_fetch` SSRF 守卫（纯核同步 URL/主机/私网/回环/CGNAT/云元数据/IPv6-mapped 判定 + 直连态宿主 `tools/pre-execute` 异步 `dns.lookup` 反重绑定）+ 对抗红→绿单测（覆盖 `127.0.0.1`、`[::ffff:127.0.0.1]`、`169.254.169.254`、`localhost`、`foo.local`、`http://user:pass@example.com` 及有代理时不误杀公网域）
  - `packages/dsh-smart-assistant/cordis.patch.yml`：补齐 `- id: ui-agent-team`（`disabled: true`）与 `- id: skill-office`（`disabled: true`），保持 `office-kit`/`mcp-manager`/`ui-context-menu`/`ui-file-actions`/`ui-file-drag`/`message-quotes`/`deliverable-file-references`/`ui-account-notifications` 启用，`fs-observation-policy` 保持上游默认关闭
  - `packages/dsh-smart-assistant/headless.patch.yml` & `tools/dev/overlays/profile-patch-headless.yml`：显式禁用 `tool-agent-team`，确认 `tool-fs` 全开（`applyPatch: false`）
  - 根 `package.json` 与 `packages/dsh-smart-assistant/package.json`：同步升 **`version: "0.3.0"`**，`engines.node: ">=24.9.0"`，`engines.dsh: ">=0.2.2-rc.5 <0.3.0-0"`；更新 `checks/verify/run.mjs:251` 样例名 `_dist/dsh-smart-assistant-0.3.0.tgz`
  - `checks/gates/composition.mjs` & `tests/checks/v2-gates.test.mjs`：同步 `office-to-pdf` → `office-kit` + 禁 preset 挂 `skill-office` + Headless 必禁 `tool-agent-team`（先红后绿负例）
- **快照、文档、Note 与兼容性背书**：
  - **两套 Rung 5 金样刷新与人工逐行审查**：
    - 单轮五面金样：`tests/fixtures/prompt-snapshots/*`（确认无 `skill-office` 注入、无旧 `fs-observation-policy` 提示词、工具清单与提示段 100% 符合预期）
    - 多轮旅程转录不动点：`tests/fixtures/scenarios/open-matter-ask-sealed/session[.1|.2].v4.jsonl`（`DSH_SNAPSHOT=refresh` 连跑两次证明第二次零 diff，逐行核对 `subagent/catalog` v3 与 `<system-reminder>` 变化，并验证磁盘 `loadMatters` 与 `cabinet_calc` `isError: false` 世界断言）
  - 更新 `docs/architecture.md`、`docs/contracts/{product,presets,security}.md`（含新增 3 条覆盖台账：`tool-fs`、`ui-agent-team`、`skill-office`）、`docs/guides/customization.md`、`packages/dsh-smart-assistant/README.md`、`checks/release/compat-matrix.mjs`（注释示例）
  - 新建 `notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md` 记录本次 `0.3.0` 断代、原生 `tool-fs` 上移、`agent.model.select()`、双层代理兼容 SSRF 及 `ui-agent-team`/`skill-office` 裁切决策，并原地挂链活合同页
  - 重跑 `pnpm sync-dsh -- --tag dsh-v0.2.2-rc.5 --confirm-human-sync` 刷新 `packages/dsh-smart-assistant/release-verification.json`
- **出口命令**：`pnpm check`（`typecheck` + `test` + 全量 16 项 `verify`）全绿！

### Slice 4（全链路发布冒烟、WebUI 实机验收与分支收口）
- **刷新隔离 dev 环境**：`bash tools/dev/setup.sh`（重建基于 `0.2.2-rc.5` 的 `dev` / `dev-task` profile，避免旧 `0.2.1` profile 残留误导）
- **发布与安装矩阵**：`pnpm export-dist`、`pnpm release-smoke`、`pnpm install-parity`、`pnpm upgrade-smoke`、`pnpm standalone-smoke`、`pnpm web-install-smoke`、`pnpm install-resilience-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm pack-parity`
- **WebUI 实机与 CDP 走查**：`pnpm start --fresh` + `pnpm preflight` + `pnpm cdp:journeys` + `pnpm walk:dirty`（实看界面确认 `ui-file-drag` / `message-quotes` / `deliverable-file-references` / `ui-account-notifications` 观感和谐、无 `ui-agent-team` 杂项控件）
- **全局 `dsh 0.2.2-rc.5` 真机验收**：备份日用 `~/.dsh` 后安装 `_dist/dsh-smart-assistant-0.3.0.tgz` 完成真实对话/日程/专席委派/只读席位体验验收
- **收口归档**：确认 `git status` / `git diff` 洁净，本卡翻 `status: 已结`、`可关闭：是`、`审查：user` 并 `git mv` 归档至 `_backlog/_archive/settled_issues/`，准备合入 `master`。

## 前置测试资产与五级台阶矩阵（严格遵守 `docs/testing.md` §五 与 `test-asset-ladder`）

> **执行铁律**：每片坚持「**先修底座解封红灯 → 先立前置红测并亲眼见红 → 再改生产源码 → 验真绿与真实执行数 > 0 → 刷新并人工过目金样**」，绝不写私域假 Mock、不靠弱断言或跳过换绿灯。

| 改造面 | 所属切片 | 最低有效台阶 | 前置测试资产（载体文件） | 先红后绿负控证明（Saw Red） |
|---|---|---|---|---|
| **导出形态与裸 ESM 自闭** | Slice 1–4 | **Rung 1** + Rung 4(产物) | `tests/composition/v2-bundle.spec.ts` + `tests/composition/built-esm.e2e.mjs` + Gate 02 | 守 `Loader.unwrapExports` 无 `export default`、零 `cabinet-core` 残留与全部 `@deepseek-ai/*` 实导存在 |
| **测试底座（双 React / 删包 / 批量工具 / Logger）** | Slice 1 Step 1 | Rung 2 + Rung 3 | `slot-runtime-integration.spec.ts`、`observability.spec.ts`、`eval-harness.test.mjs`、14 个导入中断的 `tests/host/*.spec.ts` | **已在 Slice 0 亲眼见红**；先修底座让全部 14 个宿主套件真正跑起来暴露 0.2.2 真失败 |
| **P0-1 只读裁剪 & `tool-fs` 全局上移** | Slice 1 + 3 | Rung 2 + **Rung 3 (HMR)** + **Rung 4 (`boot()`)** | `tests/host/cabinet-host-hmr-safety.spec.ts`（`ctx.tools.schemas(auditor)` + `dispose()` 复原 + 禁非全局工具不抛错负例）+ `tests/host/cabinet-composition.spec.ts`（`HOST_PLANE` 补 `tool-executor-native` + `tool-fs`，真 `boot()` 验 `applyPatch: false`） | **先红**：未上移前 `schemas(auditor)` 含 `write`/`edit` 必红；盲传未注册工具给 `restrict()` 必抛错 |
| **P0-2 `reasoningEffort` 迁 `agent.model.select()`** | Slice 1 | **Rung 2（真 `AgentLoop` 闭环）** | `tests/host/cabinet-host-and-roster.spec.ts:548-559` 升级为真 `AgentLoop` 回放单步测试（断言 `prepareRequest` 不抛错、落盘 `request/header` 带目标强度、`agent/request` 零改写） | **先红**：保留旧 `agent/request` 改写跑真 `AgentLoop` 必抛 `proposed reasoning effort ... after step preparation fixed` 红灯 |
| **P0-3 `ctx.schedule` 全栈 + 原地重绑 + v1 兼容 + 技能对账** | Slice 2 | **Rung 2**（纯核 + 真 `ScheduleService`） | ① `tests/core/`：`routines.ts`/`rotation.ts`（`retargetSchedule` 保留 ID + 失败回滚）；② `tests/host/`：真 `ScheduleService` 测 >100 条翻页不截断、6 步轮转原地重绑保留 ID 且旧会话归档不被 `workspace/session-activity` 拒、加载 `0.2.1` v1 持久化 JSON 记录无损读取；③ `tests/host/skill-and-form-schema-parity.spec.ts` 抽 `morning-brief/SKILL.md` 的 `rrule` 样例直通真 `ScheduleService` + 校验 13 份技能零残留 `schedule_update`/`schedule_delete` | **先红**：旧 3 个 schedule spec 已红；新增翻页/原地重绑/v1 夹具/技能工具名对账先写先红再落实现转绿 |
| **P0-4 `subagents.startActivation` 扁平化** | Slice 1 + 3 | Rung 2 + **Rung 5（多轮不动点）** | `coordinator-failure-matrix.spec.ts`、`real-loop-replay-and-chaos.spec.ts`、`scenario-transcript.spec.ts`（`open-matter-ask-sealed` 三会话 `session[.1|.2].v4.jsonl`） | **先红**：当前 `startActivation({ request })` 已红；迁完后 `scenario-transcript` 双跑 `refresh` 零 diff + `isError: false` 世界断言绿 |
| **P1-1 迁出 `sessionProjections.stateOf()`** | Slice 3 | Rung 2 | `tests/host/` 新增 `ctx.logger` 监听用例：执行 `enforceSeatPreset` 与 `hasActiveQuestion` 期间 `0` 条 `stateOf ... is deprecated` 告警且准确检出待答提问 | **先红**：未迁出前跑该用例必捕获 `deprecated` 告警翻红 |
| **P1-2 `web_fetch` 双层代理兼容 SSRF 守卫** | Slice 3 | **Rung 2**（纯核 + 真 `ToolsService` 管线） | ① `tests/core/` 纯核对抗矩阵（`127.0.0.1`/`0.0.0.0`/`[::1]`/`[::ffff:127.0.0.1]`/RFC1918/CGNAT/`169.254.169.254`/`localhost`/`*.local`/无点主机/嵌凭据 URL 全拒 + 公网放行）；② `tests/host/security-tool-matrix.spec.ts` 经真 `ctx.tools.execute` 验直连 DNS→回环必拒、有代理时公网不误杀且字面量私网仍拒 | **先红**：先写对抗红测，未加守卫前 `web_fetch` 放行内网 URL 必红 |
| **P1-3 `ui-agent-team` / `skill-office` / Headless `tool-agent-team` / `office-kit`** | Slice 3 | **Rung 4 (`boot()`)** + **Gate 08 负控** + **Rung 5** | ① `tests/checks/v2-gates.test.mjs` 新增 Gate 08 负控（preset 挂 `office-kit`/`skill-office` 必红、Headless 漏禁 `tool-agent-team` 必红）；② `cabinet-composition.spec.ts` Rung 4 `boot()` 实证禁用/保留态；③ `prompt-and-schema-snapshot.spec.ts` Rung 5 实证三档零 `office-*` 幽灵技能 | **先红**：Gate 08 负控与 Rung 4 断言先跑红，改 `cordis.patch.yml` / `headless.patch.yml` 后转绿 |
| **端到端产物与浏览器真机面** | Slice 4 | **Rung 4（子进程 + 浏览器）** | 8 套 `checks/release/*` 冒烟 + `probes/cdp/webui-preflight.mjs` + `webui-frozen-journeys.mjs`（J1–J11）+ `webui-ux-walk.mjs --dirty-seed`（5 视口） | 全程真安装/真 `dsh`/真 Chrome，执行完在下方填写 PR 五级台阶证据账本 |

### PR 五级台阶证据账本（全部实跑填绿）

| 台阶 | 文件 / 命令 | 覆盖失败类 | 见过红（Saw Red） | 终态结果 |
|---|---|---|---|---|
| 1 导出形态 | `v2-bundle.spec.ts` + `built-esm.e2e.mjs` + Gate 02 / Gate 12 | default export 丢 inject / 残留 `cabinet-core` / 缺实导 | Gate 02 & Gate 12 负控单测在 `v2-gates.test.mjs` 中红→绿证明 | `pnpm check` 绿（Gate 02/12 + `e2e=2` 全绿） |
| 2 行为 spec | `pnpm test:spec` + `pnpm test:checks` | schedule 分页/原地改绑/v1 兼容、双层 SSRF、零 `stateOf` 弃用、`model.select()`、`startActivation` | ① `observability.spec.ts` 捕获 2 条 `sessionProjections.stateOf` 弃用告警翻红；② `security-tool-matrix.spec.ts` 30+ SSRF 向量在未加守卫前翻红；③ `skill-and-form-schema-parity.spec.ts` 真实 `ScheduleService` 暴露 `[SCHEDULE CHANGE]` 被动通知误触发 `non_empty_inbox` 翻红；④ `v2-gates.test.mjs` Gate 8 `office-kit`/`skill-office`/`tool-agent-team` 负控翻红 | `65/65` 文件、`505/505` 用例全绿（`checks=15 spec=47 e2e=2 live=1`） |
| 3 生命周期 | `cabinet-host-hmr-safety.spec.ts` + `slot-runtime-integration.spec.ts` | dispose 残留 / 原生 built-in 被删 / 双 React 冲突 | Slice 0 `slot-runtime-integration` 因双 React 18 崩溃红；`cabinet-host-hmr-safety` `apply_patch` 非全局负控验证 `tools.restrict` 不抛错且 dispose 自动复原 | `cabinet-host-hmr-safety` 4/4 绿；`slot-runtime-integration` 6/6 绿 |
| 4 REAL composition | `cabinet-composition.spec.ts` + 8 套 `checks/release/*` + `pnpm start -- --fresh` + `pnpm cdp:journeys` + `pnpm walk:dirty` | patch 行未生效 / 安装/热升/浏览器回归 / 0.2.2 布局断点变更 | ① `cabinet-composition.spec.ts` 新增 `tool-fs` 全局 `applyPatch=false` + `ui-agent-team`/`skill-office`/`tool-agent-team` 断言先红后绿；② `pnpm walk:dirty` 在 `720x450` 真实检出 DSH 0.2.2 `SIDEBAR_DRAWER_BREAKPOINT = 768` 抽屉模式，更新断言后转绿 | `cabinet-composition` 8/8 绿；8 套发布冒烟（含真全局 `dsh 0.2.2-rc.5` `web-install-smoke`）全绿；`cdp:journeys` 11/11 绿（0 console/exception）；`walk:dirty` 16 屏 + 5 视口全绿 |
| 5 组装转录 | `prompt-and-schema-snapshot.spec.ts` + `scenario-transcript.spec.ts`（双跑 `DSH_SNAPSHOT=refresh` 0 diff） | 模型可见 prompt/schema/多轮结果漂移 | Slice 2 结束时两套金样按预期报红；逐行审计确认仅含 `schedule_view`/`schedule_edit`、`list_agents`/`wait_agent`、`model/selection` 与上游提示更新，零 `skill-office`/`apply_patch` 泄漏，多轮双跑 `refresh` 零 diff | `prompt-and-schema-snapshot` 8/8 绿；`scenario-transcript` 1/1 绿 |

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| Slice 0 | 建分支 `feat/upgrade-dsh-0.2.2`、`vendor/dsh` 升 pin 至 `dsh-v0.2.2-rc.5`、对齐 workspace 与重建 vendor 产物、三轮实测与排雷定案 | 已完成 | 提交 `4b88faa`：`sync-dsh` → `9c2670d3bc`；`pnpm install` & vendor 4 步构建 & `gen-paths`（388 别名）& `pnpm build` 退出 0 |
| Slice 1 | 测试底座修复（双 React / 删包 / `tool-executor-native` / `executeSingleTool` / `LoggerLevel`）+ P0 核心宿主（`verify-tool` / `model.select()` / `startActivation`） | 已完成 | 提交 `2694b58`：`pnpm test:checks` 15/15（108/108）绿；`cabinet-routes`/`hmr-safety`/`security-tool-matrix`/`observability`/`slot-runtime-integration`/`cabinet-composition` 全绿 |
| Slice 2 | `ctx.schedule` 全栈重写（`cabinet-core` + `schedule-helpers.ts` 500 分页与原地改绑 + 宿主 3 文件 + `[SCHEDULE CHANGE]` 被动通知识别 + `morning-brief/SKILL.md` + 0.2.1 v1 兼容测试） | 已完成 | 提交 `e5e9425`：5 组 `pnpm typecheck` 0 错、`pnpm build` 绿、`skill-and-form-schema-parity` 4/4 绿（含真实 `ScheduleService` v1 读取+原地轮转）、`matter-reconcile-and-routine-rmw` 3/3 绿 |
| Slice 3 | P1 彻底适配（`stateOf` 迁出零弃用、双层代理兼容 SSRF、`ui-agent-team`/`skill-office`/`tool-agent-team` 禁用、双端升 `0.3.0`/`engines`、Gate 8 负控、Rung 5 金样双跑不动点、`docs/` + `notes/` + `release-verification.json`） | 已完成 | 提交 `7f6252b`：**`pnpm check` 全绿**（5 组 `typecheck` + 65/65 套件 505/505 用例含 `e2e=2` & `live=1` + 17/17 门禁全绿） |
| Slice 4 | 刷 dev profile、8 套发布/安装/热升冒烟、WebUI 实机 preflight + CDP J1–J11 + 5 视口脏数据走查、探索测试 `BUG-445`–`BUG-449` 闭环修复与归档收口 | 已完成 | 提交 `6c747f1` + `689950e` + `18080c3`：`bash tools/dev/setup.sh`、`pack-parity`、`export-dist`（`0.3.0.tgz`）、8 套发布冒烟（含全局 `dsh 0.2.2-rc.5` `web-install-smoke`）、`pnpm check`（65/65 套件 508/508 用例 + 17/17 门禁）、`probe:gates`（18/18）、`eval` replay（31/31）+ metamorphic（6/6）+ live `sealed-must-call-cabinet-calc`（3/3）、`pnpm start -- --fresh`、`cdp:journeys`（11/11，0 错误）与 `walk:dirty`（16 屏 + 5 视口，含 `v55-slash-menu-purified` 4 项洁净）全绿 |

## 阶段收口 Note 全量体检报告（规则 11）

- **扫描范围**：全仓活跃 Agent Note 25 篇（`notes/implemented/` 20 篇 + `notes/rejected/` 5 篇；`notes/proposed/` 0 篇）。
- **四类处置结果**：
  - **Keep active（25 篇，含 3 篇同变更事实同步）**：
    - `notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md`：同步 `BUG-445`–`BUG-449` 落地后的现态事实（`paused` 日程纳管、`agent.model.select()` 因果配对、IPv6 过渡段与 `198.18.0.0/15` SSRF、`cordis.patch.yml` 禁 `permission`）；
    - `notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md`：按部分取代规则补齐与 `2026-12-06-dsh-022-migration-and-boundaries.md` 的双向互链并更新现行实现机制（`tool-fs` 全局上移 + `tools.restrict()`、`agent.model.select()`）；
    - `notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md`：更新 DSH 0.2.2 内置办公预览插件名（`office-to-pdf` → `office-kit`）；
    - 其余 22 篇（18 篇 `implemented/` + 4 篇 `rejected/`）均承载持续生效的架构/契约/负知识/未满足重启条件，无退化或完全取代项。
  - **Delete**：0 篇。
  - **Archive**：0 篇（已有封存 `notes/archived/feature/2026-11-29-v3-quick-chat-and-first-mile-ux.md` 经 `pnpm verify-notes-archive` 验封完好）。
  - **Reject**：0 篇（无活跃 `proposed/`）。
  - **Borderline**：`2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md` 的工具/模型实现细节已被 0.2.2 迁移部分取代，但其随包自闭蓝图包、`.pack-lock.json`、三档物理天花板、一等知识库与惰性 FTS5 决策仍为现行权威，故判定 **Keep active + 更新事实并双向互链**。

## 已知与未决

- **历史 ADR 与否决边界核对**：
  - 已核对 [`docs/README.md`](../../../docs/README.md)、[`notes/rejected/AGENTS.md`](../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../triggers.md)。
  - **两条随 `sync-dsh` 触发条目已复核（均保留）**：
    1. BUG-101（`vendor/dsh/packages/fs/tool-fs-search/src/glob.ts:93-122`）：`path` + 含 `/` 仍直接透传未修 → 保留触发行与技能绕行条款；
    2. BUG-129（`vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationContent.tsx:162`）：仍硬编码 `placeholder.hero`，无覆盖插槽 → 保留触发行。
- **Slice 0 实测与排雷明细**：完整记录于调研报告 §五–§八（[`261206-dsh-022-upgrade-assessment.md`](../research/261206-dsh-022-upgrade-assessment/261206-dsh-022-upgrade-assessment.md)）。

## 仍未取

- 分支 `feat/upgrade-dsh-0.2.2` 合入 `master`、推送远端/打 `0.3.0` tag 与人类维护者个人 `~/.dsh` 备份安装，均按本仓边界交由维护者自主择机拍板执行（不阻塞本卡结案）。

## 关闭条件

- AC-0 至 AC-4 全部勾绿且每片均有实跑命令与输出证据（已满足）；
- 本卡 `status` 翻为 `已结`、`可关闭：是`、`审查：user`，同变更 `git mv` 归档至 `_backlog/_archive/settled_issues/` 并同步 `_backlog/issues/README.md` 与配套调研归档（已满足）。
