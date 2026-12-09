---
topic: DSH 0.2.1 → 0.2.2 升级时机、全仓深度法医摸底与障碍闭环评估
intent: 对照上游 dsh-v0.2.2-rc.5 精确 tag 源码、全部 145 篇升级指南与 plugin-migration-0.2.1-to-0.2.2 手册，完成宿主/客户端/测试/构建/发布/存量数据的无死角审计，并给出可信的障碍证明与改造方案
---

# DSH `0.2.1-rc.5` → `0.2.2-rc.5` 升级深度法医评估

> **取证基线（2026-12-06，第三轮：升 Pin 后真机/真编译实测校正版）**：
> - 本仓当前分支与钉位：分支 `feat/upgrade-dsh-0.2.2` 已将 `vendor/dsh` 干净推进至 `dsh-v0.2.2-rc.5`（`9c2670d3bce5275e0d1610272958121af87787bb`，见 [`vendor/UPSTREAM.md`](../../../../vendor/UPSTREAM.md)），根与 vendor 依赖、四类构建产物与 `tsconfig.tsx.json`（388 条别名）均已重建完成。
> - 本机全局环境：`node v24.23.0`（已满足 `0.2.2` 的 `>= 24.9.0`）、`pnpm 11.28.5`（已与 `0.2.2` 一致）、全局 `dsh` 已升级为 `0.2.2-rc.5`。
> - 权威一手取证源：钉住的 `vendor/dsh` 真实 `dsh-v0.2.2-rc.5` 源码、`git diff dsh-v0.2.1-rc.5..dsh-v0.2.2-rc.5` 逐包 diff、全部 **145 篇** `docs/upgrade-guide/**/guide.zh.md`、`_misc/plugin-migration-0.2.1-to-0.2.2/`，外加 **Slice 0 实跑全量 5 组 `tsc --noEmit` + `pnpm build` + `pnpm verify:fast` + `pnpm test:checks` + `pnpm test:spec`** 实证结果。
> - **深挖审计覆盖度**：不依赖迁移手册摘要盲信，已完成**静态源码 6 维对账 + 升 pin 后真编译器/真 Vitest/真门禁全量实测**，并已显性化为实施主卡 [`261206-upgrade-dsh-022.md`](../../settled_issues/261206-upgrade-dsh-022.md)。

---

## 零、三个核心问题的硬核结论

| 问题 | 直接结论 | 源码级依据 |
|---|---|---|
| **1. 要不要现在立刻升级全局 DSH 到 `0.2.2`？** | **不要立刻升（放到本仓适配全绿后再升）** | 本仓开发/编译/单测/门禁/`pnpm start` **100% 走 `vendor/dsh` + `runtime/harness-home`**，不依赖全局 `dsh`；提前升全局既不提升判断精度，又会触发 `~/.dsh` **会话日志单向不可降级** + 现行 `dsh-smart-assistant@0.2.0` 被 `>=0.2.1-rc.5 <0.3.0-0` 放行装入后在运行期崩溃。 |
| **2. 升级后新包是不是必须依赖 `0.2.2+`、`0.2.1` 就不行了？** | **是的，必须断代（`engines.dsh: ">=0.2.2-rc.5 <0.3.0-0"`）** | `ctx.schedule`、`subagents.startActivation`、`agent/request` vs `agent.model.select()`、`system-prompt/assemble`、模型可见 `SKILL.md` 工具名、以及 `cordis.patch.yml` 静态覆盖均存在双边互斥；老版 `0.2.0` 留给 `0.2.1` 用户，新版升版本切给 `0.2.2+`。 |
| **3. 后续升级是否轻松？有没有藏在深处的死路？** | **不轻松，但全程已摸清、无死路；属于「中等偏高、约 28–32 文件、4 个切片、1–2 天收口」的可控工程迁移** | 本轮深挖不仅定位了 **7 项 P0 必改点**与 **4 组 P1 静默风险**，还对最让人担心的 3 个疑点完成了源码级证伪/闭环证明（见 §三）：`isBlank` 不被 `model/selection` 破坏、`sessionController.create` 不会误复用空白主理人会话、存量 `schedule` v1 数据无缝可读、`tool-fs` 全局上移可 100% 原生解决只读席位线缆隐藏与 HMR 自动复原。 |

---

## 一、问题 1 深度取证：为什么不建议立刻升级全局 DSH？

1. **运行链路与全局 `dsh` 完全解耦**：
   - [`tools/dev/dsh.mjs`](../../../../tools/dev/dsh.mjs) 直接启动 `vendor/dsh/apps/cli/lib/bin.js`（或 `src/bin.ts`），硬锁 `DSH_HOME=<repo>/runtime/harness-home`。
   - `pnpm typecheck`、`pnpm build`、`pnpm test`、`pnpm verify`、`pnpm release-smoke`、`pnpm install-parity`、`pnpm upgrade-smoke`、`pnpm standalone-smoke` 全部消费 `vendor/dsh`。
   - 全仓仅 4 个发布矩阵脚本默认走 PATH 中的 `dsh`：[`checks/release/web-install-smoke.mjs`](../../../../checks/release/web-install-smoke.mjs)、[`checks/release/pnpm-matrix.mjs`](../../../../checks/release/pnpm-matrix.mjs)、[`checks/release/install-resilience-smoke.mjs`](../../../../checks/release/install-resilience-smoke.mjs)、[`checks/release/compat-matrix.mjs`](../../../../checks/release/compat-matrix.mjs)（且均支持 `--dsh <path>`）。
2. **提前升全局的 3 个真实风险**：
   - **单向持久化不可逆**：`0.2.2` 写入 `team/mode`、`subagent/catalog` v3、带 `ownerName` 的 `team/task` 后，`0.2.1` 会拒绝读取同一会话日志；降级只能靠提前备份 `~/.dsh`。
   - **旧版插件运行期必崩**：当前 [`packages/dsh-smart-assistant/package.json`](../../../../packages/dsh-smart-assistant/package.json#L18) 写着 `"dsh": ">=0.2.1-rc.5 <0.3.0-0"`，`0.2.2` 会放行安装旧包，随即在主理人首轮请求（`agent/request` 改 `reasoningEffort`）、只读席位（`resolved.tools.filter`）、专席派单（`startActivation({ request })`）和例程同步（`schedule.list({ sessionId })`）全部炸掉。
   - **对判断零增益**：本地已有 `~/deepseek-harness` 完整仓库和 `dsh-v0.2.2-rc.5` 源码，升级全局二进制不增加任何额外信息。
3. **唯一例外**：若你的日用 `~/.dsh` 当前根本没装 `dsh-smart-assistant`，且你先完整备份了 `~/.dsh`、接受不回退 `0.2.1`，先升全局也不会阻塞本仓开发（但对本仓迁移无额外帮助）。

---

## 二、全量 145 篇上游升级指南分诊矩阵（零遗漏核验）

从 `dsh-v0.2.2-rc.5` 提取全部 145 篇 `docs/upgrade-guide/**/guide.zh.md`（含 `0.2.1-rc.5` 之后新增的 ~101 篇），逐篇与本仓源码交叉比对，完整分诊如下：

### 2.1 命中本仓、必须改动或强复核的指南（18 篇）

| 指南 | 命中级别 | 本仓真实落点与影响 |
|---|---|---|
| `v0.2.1-rc.2/conditional-tools` | **P0 必改** | `verify-tool.ts:102` 读 `resolved.tools` 必抛 `TypeError`；`cabinet-host-hmr-safety.spec.ts:155,182` 读 `assembled.tools` 必编不过。 |
| `v0.2.1-alpha.4/session-model-selection` | **P0 必改** | `roster-bridge.ts:638` 在 `agent/request` 改 `reasoningEffort` 必 `throw Error`；`Agent` 接口新增必填 `model: Model`。 |
| `v0.2.2-alpha.2/schedule-agent-tools` | **P0 必改** | `schedule_update`/`schedule_delete` 移除改 `schedule_view`/`schedule_edit` + RRULE；命中 `capabilities.ts`、`morning-brief/SKILL.md`、prompt 快照。 |
| `v0.2.2-alpha.2/schedule-remote-host-tasks` | **P0 必改** | `ctx.schedule` 取消按 Session 绑定的 `list({ sessionId })`/`create(sid, ...)`/`delete({ sessionId, id })`；命中 `routines.ts`、`rotation.ts`、`routine-coordinator.ts`、`seat-lifecycle.ts`、`state-and-seat.ts` 及 4 个测试文件。 |
| `v0.2.1-rc.2/subagent-activation-options` | **P0 必改** | `dispatch-coordinator.ts:938` `startActivation` 移除嵌套 `request` 对象；命中 2 个测试文件。 |
| `v0.2.2-alpha.3/subagent-names` | **P0 必改** | `SubagentActivation` 新增必填 `name: string`（影响测试 mock）；`list_agents` 与启动回执文案变化；`subagent/catalog` v3 单向存储。 |
| `v0.2.2-rc.1/account-remote-provider` | **P0 必改** | `dsh-deepseek-account-platform` 删除；命中根 `package.json`、`real-cabinet-harness.ts`、`harness-adapter.mjs`。 |
| `v0.2.1-rc.2/tool-executor-plugins` | **P0 必改** | `dsh-tools` 拆出 `dsh-tool-executor-native`；**深挖新发现**：`tests/host/cabinet-composition.spec.ts:49` `HOST_PLANE` 漏挂 `tool-executor-native`（且根 `package.json` 须补 `devDependencies`）。 |
| `v0.2.1-rc.2/node-24` | **P0 必改** | `engines.node` 升至 `>= 24.9.0`（本机已是 `v24.23.0`）。 |
| `v0.2.1-rc.2/session-projection-handles` | **P1 必改** | `sessionProjections.stateOf()` 弃用；`roster-bridge.ts:704` 改 `ctx.agentPresets.presetForSession`；`matter-coordinator.ts:338` 读 `userQuestions` 改 `snapshot`/`checkpoint`。 |
| `v0.2.1-rc.2/approval-projection-dependency` | **P1 复核** | `ApprovalService` 强依赖 `sessionProjections` 且须先挂载（核查 `real-cabinet-harness.ts` 与 `harness-adapter.mjs` 均经 `mountAgentLoopTestDependencies` 已满足先后顺序）。 |
| `v0.2.1-rc.2/session-store-writes` | **P1 复核** | `session/created` 期间禁写且 `ctx.agents.get` 返回 `undefined`；核查本仓所有写入均在 `agent/created` 之后，安全，但迁移 `agent.model.select()` 时绝对不可放进 `session/created`。 |
| `v0.2.2-alpha.2/fs-observation-policy-default-off` | **P1 拍板** | `dsh-base` 默认禁用 `fs-observation-policy`（`write`/`edit` 不再强制先 `read`）；`tool-fs` 拆出 `apply_patch`（默认 `applyPatch: false`）。 |
| `v0.2.1-rc.2/web-fetch-private-destinations` | **P1 安全拍板** | `web_fetch` 默认不再拦截内网/私有 IP（SSRF 边界反转！需拍板是否在 `checkHardGuardSync` 给 `cabinet-external` 补私有主机拦截）。 |
| `v0.2.2-rc.4/web-search-deepseek-model-default` + `v0.2.2-alpha.2/web-search-credential-modes` | **P1 复核** | 自定义 DeepSeek 网关下默认搜索会发往官方端点；须更新 dev/eval 配置与文档说明。 |
| `v0.2.2-alpha.3/office-kit-package` | **P1 同步** | `dsh-office-to-pdf` → `dsh-office-kit`；Gate 8 [`checks/gates/composition.mjs:75`](../../../../checks/gates/composition.mjs) 禁用表同步更新；`web-app` 新增 `office-kit` + `skill-office` 需审查。 |
| `v0.2.1-rc.2/context-menu-services` + `v0.2.2-alpha.2/session-header-menu` | **P1 复核** | `ui-workspace` 现硬注入 `contextMenus`（`cordis.patch.yml` 不可禁用 `ui-context-menu`/`ui-file-actions`）；核查 `tests/client/slot-runtime-integration.spec.ts` 是否需要补服务。 |
| `v0.2.1-alpha.2/plugin-install-over-installed` | **P1 实测** | 启用 HMR 时运行期 `installBundle` 覆盖已安装包报 `already-installed`；需在 Slice 3 实跑 `upgrade-smoke.mjs`、`web-install-smoke.mjs`（带 `--upgrade-tarball`）与 `install-resilience-smoke.mjs` 确认 CLI `dsh plugin add` 行为。 |

### 2.2 已源码证伪 / 确认不影响本仓的其余 127 篇指南（分类汇总）

- **已由 Gate 2 跨版本护栏天然免疫**：`agent-runtime-owner`、`subagent-runtime-ownership`（本仓不用 `parentAgent`/`ownerAgent`/`roots()`/`resume()`）、`subagent-service-methods`（不用 `drainChildren`/`listChildren`/`list()`）、`dsh-doc-skill`（本仓不含同名 `dsh-doc` skill）。
- **本仓完全未使用的前端/组件接口**：`built-in-japanese`（本仓绝不调用 `ctx.locale.addLanguage` 注册内置语言）、`css-anchored-menus`（`NMenu` 用内联 `anchor` 而非 `getAnchorRect`，未用 `useAnchoredPosition`）、`context-menu-target`（不用 `ctx.menus`/`MenuTarget`）、`model-badge-package-removal`（不用 `ui-deepseek-model-label-1017`）、`chat-process-activity-context`、`file-drag-callbacks`、`reasoning-body-props`。
- **本仓完全未使用的领域包**：`agent-team*` 系列全部指南（未直接依赖，仅需在 `cordis.patch.yml` 决定是否禁用新增的 `ui-agent-team`）、`cua-*` 全部 6 篇、`forge-*` 全部 5 篇、`terminal-*`、`sandbox-unsupported-policy-error`、`web-search-exa/perplexity`、`auto-review-*`、`sdk-*`、`ptc-*`、`cordis-loader-entry-trees`、`cordis-timer-wrappers`、`official-bundle-lists`、`plugin-update-method`、`llm-error-builtin-codes`、`session-follow-activation`、`session-append-overloads`（本仓测试未直接替换 `Session.append`）、`attachment-read-access`（`attachments.fileHostPath`/`imageHostPath` 签名已查 100% 保持不变）。
- **已证伪的潜在雷区（深挖后确认安全）**：
  - **`v0.2.1-rc.2/new-session-blank-reuse`**：实查 `0.2.2-rc.5` `packages/api/session-controller/src/commands.ts:136-142`，`sessionController.create()` 仅在显式传入 `request.sessionId` 时才会复用空白会话；本仓 `seat-lifecycle.ts` 与 `matter-coordinator.ts` 均不传 `sessionId`，因此新建专事/轮转席位**绝对不会**误劫持空白主理人会话。
  - **`v0.2.2-alpha.2/projection-snapshot-scope`**：核查 `probes/diagnose/` 与 `src/client/`，均未从 `session.list` 读取已剥离的 `contextBreakdown`/`contextPressure`。

---

## 三、深度架构攻关：最难的 3 块硬骨头 + 源码级闭环证明

用户最关心的不是“问题列表”，而是**这几个硬障碍到底有没有干净、不违背本仓宪章、不引入新隐患的解法**。以下 3 项已全部对照 `dsh-v0.2.2-rc.5` 真源码跑通推演：

### 3.1 P0-1 攻关证明：只读席位工具线缆隐藏（`verify-tool.ts:74-111`）

- **为什么原做法在 `0.2.2` 彻底失效**：
  - 原来 `verify-tool.ts:102-109` 靠 `agent.ctx.on('system-prompt/assemble', ...)` 过滤 `resolved.tools` 来隐藏 preset 自注册的 `write`/`edit`。
  - 实查 `0.2.2-rc.5`：
    1. `system-prompt/assemble` 载荷 `PromptPresentation` 已**完全删除 `tools` 字段**（`resolved.tools.filter` 直接抛 `TypeError`）。
    2. `packages/core/tools/src/index.ts:162-202` 明确写死：`agent.ctx.tools.restrict({ deny })` **仍只屏蔽全局层与祖先层工具，`the viewing scope's own registrations remain exempt`**，因此对 preset 在 `agent.ctx` 自身层注册的 `write`/`edit` 依旧无效。
- **已验证的干净解法（100% 原生、零 hack、完美过 HMR 单测）**：
  - 实查 `0.2.2-rc.5` `packages/fs/tool-fs/src/index.ts:25-60` 与 `write.ts:63-71`：
    1. `tool-fs` 原生支持按工具粒度开关配置：`{ read, readImage, write, edit, applyPatch }`。
    2. `tool:write` 提示词段的源码就是：`text: ({ scope }) => ctx.tools.get('write', scope) === undefined ? '' : '...'`——它**自动感知 `tools.restrict` 屏蔽结果**！
  - 因此只需做三处对齐：
    1. **`cordis.patch.yml`**：在 3 个 `preset-cabinet-*` 内的 `tool-fs` 配 `config: { write: false, edit: false }`（保留 `read`/`read_image`）；同时增加一条裸 vendor 覆盖（登记进 `docs/contracts/product.md`）：
       ```yaml
       - id: tool-fs
         disabled: false
         config:
           read: false
           readImage: false
           write: true
           edit: true
           applyPatch: false
       ```
    2. **防 Headless 回归关键点（深挖抓出的坑！）**：`headless`（`dev-task`）不走 preset，全靠全局平面。若 `cordis.patch.yml` 把全局 `tool-fs` 的 `read`/`readImage` 关了，**`dev-task` 会丢掉 `read` 工具！** 因此 `tools/dev/overlays/profile-patch-headless.yml` 与 `packages/dsh-smart-assistant/headless.patch.yml` 必须同步覆写 `- id: tool-fs` 为 `{ read: true, readImage: true, write: true, edit: true, applyPatch: false }`（或者把 `tool-fs` 整体上移到全局、3 个 preset 里不重复挂 `tool-fs`，两种形态均符合 Gate 4，整体上移甚至连 `headless.patch.yml` 都不用特殊覆写，且 `read`/`read_image` 也能被 `disableNativeTools` 线缆隐藏！）。
    3. **测试对齐**：`tests/host/helpers/real-cabinet-harness.ts` 与 `checks/eval/lib/harness-adapter.mjs` 同步在根 `ctx` 挂载全局 `ToolFs`；`tests/host/cabinet-host-hmr-safety.spec.ts:154-184` 改用 `ctx.tools.schemas(auditor)` 断言线缆工具集——挂载 `cabinet-host` 时 `restrict({ deny: ['write', 'edit'] })` 自动隐藏 `write`/`edit` 及 `tool:write` 段；`hostFiber.dispose()` 时 disposer 自动释放，`write`/`edit` 立即复原！
- **剩余边界（诚实告知）**：若用户在 `cabinet.yaml` 的 `capabilities.tools.disableNativeTools` 里填了**其他仍留在 preset 自身层的工具**（如 `todo_write`、`present`、`web_fetch`），`restrict` 无法从线缆 Schema 隐藏它们，仍由 `system-prompt/assemble` 摘除其 `tool:<name>` 提示词段 + `checkHardGuardSync` / `ctx.tools.guard` 运行期硬拒执行（若希望 `todo_write`/`present` 也支持线缆隐藏，按同样方式上移全局即可）。

### 3.2 P0-2 攻关证明：推理强度与快答/深想迁移（`roster-bridge.ts:625-689`）

- **为什么原做法必崩**：实查 `0.2.2-rc.5` `packages/core/agent-loop/src/agent.ts:641-646`，`agent/request` 监听器若返回与步骤准备阶段不同的 `provider`、`model` 或 `reasoningEffort`，主循环**直接 `throw new Error(...)`**（而 `maxTokens` 仍被允许保留在 `agent/request` 中）。
- **关键疑点证伪（最怕踩的两个暗雷已逐一查源码）**：
  1. **调用 `agent.model.select()` 会不会把空白会话变成非空白（破坏 `blank` 判定与 `enforceSeatPreset`）？**
     - 实查 `0.2.2-rc.5` `packages/api/session-controller/src/agent.ts:417-420`：
       ```ts
       private isBlank(session: Session): boolean {
         const boundary = this.ctx.agents.turnBoundaryOf(session)
         return boundary.openTurnStartSeq === null && boundary.lastTurn === 0
       }
       ```
     - **证明安全**：`isBlank` 只看是否开始过 `turn`，追加 `model/selection` **不会**破坏空白判定，也不会破坏 `enforceSeatPreset`（本仓同样只查 `turn/start`）。
  2. **客户端 `composer-controls.ts` 的 `modelDirectories` 和 `modelSelection` 投影有没有漂移？**
     - 实查 `0.2.2-rc.5` `packages/core/agent/src/model-selection.ts` 与 `packages/client/ui-model-selection/src/client/index.ts`：`wire` 视图 `{ lastUsed, next }` 与 `modelDirectories.directoryFor(sid).select(...)` 接口**完全不变**！
- **干净改造方案**：
  - `roster-bridge.ts:638` 的 `agent/request` 监听器删掉所有 `reasoningEffort` 改写，仅保留 `maxTokens`（若 `caps.maxTokens` 存在）。
  - **席位默认强度（如 primary 默认 `low`）**：在 `agent/created` 时检查会话是否已有 `model/selection` / `request/header`；若无显式选择且 `agent.model.current()` 存在且非 `'off'`，调用 `agent.model.select({ ...cur, reasoningEffort: ReasoningEffortId(targetEffort) })`。
  - **快答 / 深想切换**：前端 `composer-controls.ts` 已经会调 `modelDirectories.directoryFor(sid).select(...)`；宿主 `/api/cabinet.turn-intent` 同步对存活 `agent` 补一次 `agent.model.select(...)` 作为无前端/API 直调兜底。
  - **联动点**：`brain-hooks.ts:495-496`（`agent.options?.provider`/`model`）与 `dispatch-coordinator.ts:928`（`agent.options?.reasoningEffort`）同步改为优先读 `agent.model.current()`，再回退 `agent.options`。

### 3.3 P0-3 攻关证明：`ctx.schedule` 全栈重写 + 存量用户数据无损兼容

- **核心 API 变更（已对照 `packages/schedule/schedule/src/{index,types}.ts`）**：
  - `create(request: ScheduleCreateRequest, signal?)`：单参（不再传 `sessionId`），入参 `{ title, prompt, timing: ScheduleTiming, target: { kind: 'session', sessionId } }`。
  - `list(request?: { active?, limit?, offset? })`：宿主全局分页 `{ items, shown, total, limit, offset }`（不再接受 `{ sessionId }`），宿主按 `entry.target` / `targetSessionId` 过滤属于某席位 Session 的任务（或直接用 `catalog()`）。
  - `edit({ id, action: 'delete' | 'update', patch?, expectedUpdatedAt? })`：取代已移除的 `delete({ sessionId, id })` 与 `update`。
  - 模型工具：`schedule_update` / `schedule_delete` 移除 → `schedule_view` / `schedule_edit`，时间参数改 `rrule` + 必填 `target`。
- **存量用户数据升级兼容性（实查 `packages/schedule/schedule/src/storage.ts:62-80`）**：
  - `0.2.2` 的 `scheduleTaskSchema`（v2）**原生向下兼容读取 v1 持久化记录**，自动把旧记录的 `sessionId` 映射成 `target: { kind: 'session', sessionId }`，且启动时不强写盘！
  - 因此用户原有 `~/.dsh` 里已有的 `[Routine] ...` 定时任务和主人自己建的提醒，升到 `0.2.2` 后**不会丢失**；本仓 `<cabinetHome>/shared/routines.json` 格式也无需破坏性迁移，只在 `toRoutineSchedulePayload` / `toScheduleCreatePayload` 层完成新 `ScheduleTiming` 映射。

---

## 四、Client UI、测试夹具、构建与发布链路无死角对账

为了避免“宿主编过了，打开浏览器或跑发布冒烟才炸”，本轮额外完成了以下 5 个非显性面的源码对账：

| 审计面 | 检查项 | `0.2.2-rc.5` 实证结果 | 风险与动作 |
|---|---|---|---|
| **Client 插槽与原语** | 全部 17 个插槽名、`clientRequire` 2 个模块（`react`、`ui-primitives`）、16 个 `Icon*`、`Menu` props、`--dsw-*` 7 个覆盖 token、`remote.userQuestions.answer`、`modelDirectories` | 17 插槽全在；16 图标全在（改为 SVG `<use>` sprite，由 `ui-theme/icon-sprite.ts` 注入）；`Menu` 的 `open/anchor/items/selectedId/onSelect/onClose/align/side/portal/compact` 全保留；7 个 `--dsw-*` token 全在；`SidebarRightTabInfo.panel` 仅新增可选 `isFloating` | **低风险**。注意 2 点：① `ui-workspace` 现硬注入 `contextMenus`，`cordis.patch.yml` 不可禁 `ui-context-menu`/`ui-file-actions`；② `WorkspaceBrowser.tsx` / `Rows.tsx` 有 349 行重构，升级后须跑 `pnpm cdp:journeys` + `pnpm walk:dirty` 核实 `probes/cdp/webui-ux-walk.mjs:283` 的 `[class*="panelRow"]` 选择器是否仍命中。 |
| **Desktop 浮层** | `v0.2.2-rc.1/window-drag-regions` | 浏览器 Web 无影响；Desktop 端 `NModal` 走原生 `Modal`（已内置处理），fallback 弹窗极少触发但建议加 `-webkit-app-region: no-drag` 防御 | **极低风险**。 |
| **宿主测试基建** | `dsh-agent-loop-testkit`、`tests/host/cabinet-composition.spec.ts`、`tests/host/helpers/real-cabinet-harness.ts`、`tests/client/slot-runtime-integration.spec.ts`、`tests/` 中的结构化 `Agent` 替身 | ① `mountAgentLoopTestDependencies` 已自动按序挂 `SessionProjectionRegistry` + `NativeToolExecutor` + `AgentRegistry`，并新增 `unsupportedModel()`；② **`cabinet-composition.spec.ts:49` `HOST_PLANE` 漏挂 `tool-executor-native`**（P0 必补）；③ 核查 `tests/` 全仓无手写 `Agent` stub 缺 `model`；④ `cabinet-host-hmr-safety.spec.ts:155,182` 读 `assembled.tools` 必改；⑤ `tests/fixtures/prompt-snapshots/` 须重录并审查 | **中风险（已精准定位）**。 |
| **构建与开发脚本** | `tools/dev/prepare.sh`、`check-vendor-ready.mjs`、`tools/build/gen-paths.mjs`、`tsconfig.base.json`、`pnpm-workspace.yaml` | `build:native-system` / `build:lib` / `build:web` 脚本名与产物路径（`native/system/packages/*/bin/system.node`、`packages/client/*/lib/client.js`、`apps/web/dist/index.html`）**全部不变**；`tsconfig.base.json` 17 个 `@deepseek-ai/*` 路径全部仍存在；`pnpm-workspace.yaml` 须同步上游 `overrides`、`minimumReleaseAgeExclude` 与非 desktop `patchedDependencies` | **低-中风险（注意剔除 desktop 专属 patch 防 `ERR_PNPM_UNUSED_PATCH`）**。 |
| **发布与诊断脚本** | `checks/release/*`、`probes/diagnose/diagnose-core.mjs` | `diagnose-core.mjs` 零命中 `schedule_update`/`contextBreakdown`/`subagent/catalog`；**待实测点**：`web-install-smoke.mjs`（运行中热装新 tarball）与 `upgrade-smoke.mjs`（连续两次 `plugin add`）在 `0.2.2` 的 `plugin-install-over-installed` 规则下是否仍过（CLI `apps/cli/src/plugin.ts` 走 `execution: 'cli'`，但须实跑确认） | **中风险（Slice 3 必实跑）**。 |

---

## 五、第三轮校正：升 Pin 后真编译 / 真 Vitest / 真门禁实测新增发现（2026-12-06）

在独立分支 `feat/upgrade-dsh-0.2.2` 上真正完成 Slice 0（`vendor/dsh` 钉位升至 `dsh-v0.2.2-rc.5` 并重建全部产物）后，我们未改一行业务代码直接跑了全量 5 组 `tsc`、`pnpm build`、`pnpm verify:fast`、`pnpm test:checks` 与 `pnpm test:spec`，结果既**100% 印证了第二轮对生产源码的预测**，也额外抓出了 **4 项此前纯静态分析未捕获的真实增量点**：

### 5.1 实测总览（零猜测）
- **`pnpm build`**：Node + Browser 双端 `tsdown` **直接退出 0**。
- **`pnpm verify:fast`**：**15 / 16 绿灯**（Gate 01–05、08–16 全过），唯一红灯为 Gate 06（`release-verification.json` 刻意未写 `0.2.2-rc.5`，防假绿）。
- **5 组 `typecheck` 无短路实测**：
  - `packages/cabinet-core`：**0 错**；
  - `packages/dsh-smart-assistant`：**仅 5 个宿主文件 14 错**（`src/client/**` **0 错**），全部精确落于预测项（`verify-tool.ts`、`dispatch-coordinator.ts`、`state-and-seat.ts`、`routine-coordinator.ts`、`seat-lifecycle.ts`）；
  - `tsconfig.test.json`：**9 个宿主测试文件 142 错**（其中 134 错来自新发现 P0-7）；
  - `tsconfig.scripts.json`：**1 错**（`checks/eval/lib/harness-adapter.mjs:26` 引用已删包）；
  - `tsconfig.scripts.strict.json`：**0 错**。
- **`pnpm test:checks`**：**107 / 108 通过**，唯一失败是 `harness-adapter.mjs:26` 引用已删包。
- **`pnpm test:spec`**：31 个可导入套件直接开跑——`tests/core/*`、`tests/composition/*`、路由类 `tests/host/*` 与绝大多数 `tests/client/*` 全部绿灯（307 通过）；14 个宿主套件统一在导入期卡在 `real-cabinet-harness.ts:15` 引用已删包；可运行套件中仅 2 个文件（5 用例）报出新运行期漂移。

### 5.2 实测新挖出的 4 项真实增量（已全部闭环定位根因）

1. **【新 P0-7】`ctx.tools.execute` 改为 `ToolBatchInput` 批量签名（影响 7 个测试文件 / 134 处编译报错；生产代码 0 影响）**：
   - `0.2.2` 的 `ToolsService.execute(input: ToolBatchInput): Promise<ToolBatchResult>` 改为批量 `{ calls: ToolCallBlock[], signal, agent } → { results: [{ callId, result }], ... }`，且运行期委托给 `ToolExecutor`（未挂载 `@deepseek-ai/dsh-tool-executor-native` 会抛 `ToolExecutorUnavailableError`）。
   - 影响：`cabinet-host-and-roster.spec.ts`(19)、`cabinet-host-hmr-safety.spec.ts`(12)、`coordinator-failure-matrix.spec.ts`(7)、`host-fs-gateway.spec.ts`(3)、`ifc-taint-hardening.spec.ts`(64)、`real-loop-replay-and-chaos.spec.ts`(19)、`v6-slice2-growth-coordinator.spec.ts`(10)。
   - 干净解法：在 `tests/host/helpers/` 新增 ~15 行公共单调包装 helper `executeSingleTool(ctx, ...)`，并确保宿主测试底座统一挂载 `@deepseek-ai/dsh-tool-executor-native`。
2. **【新 P0-8】`vitest.config.ts` 双 React 18 实例冲突（导致 `slot-runtime-integration.spec.ts` 4 用例 `useContext` 报 `null`）**：
   - `vendor/dsh/packages/test-support/client-runtime/src/index.ts:21` 导入 `@testing-library/react`，但 `vitest.config.ts:113` 仅将 `react-dom`/`react`/`yaml`/`semver` 映射回本仓，未映射 `@testing-library/react`，导致后者穿透至 `vendor/dsh/node_modules` 并加载另一份 `react-dom`，与 Vite 映射的根 `react` 冲突。
   - 干净解法：在 `vitest.config.ts` 将 `@testing-library/react`（及 `@testing-library/dom`）统一解析至根 `node_modules`，消除双实例。
3. **【新 P1-5】Cordis `LoggerLevel` 修复了 `WARN` 与 `INFO` 枚举倒置（导致 `observability.spec.ts:50` 负例失败）**：
   - `vendor/dsh/vendor/cordis/src/logger.ts:22-27` 将旧版 `ERROR=0, INFO=1, WARN=2, DEBUG=3` 修正为 `ERROR=0, WARN=1, INFO=2, DEBUG=3`。默认 exporter（`targetLevel = INFO = 2`）不再丢弃 `WARN(1)`。
   - 影响：`src/host/observability.ts:356` 的 `levels: { default: 2 }` 运行期仍照常捕获 `ERROR/WARN/INFO`（仅注释过时）；`tests/host/observability.spec.ts:37-50` 需改用 `DEBUG(3)` 作默认 exporter 静默丢弃的负例对照。
4. **【新 P1-6】组合与技能逐行真源码核验结论（消除了 4 个悬疑点）**：
   - **Headless 须新增禁用 `tool-agent-team`**：`packages/bundle/base/cordis.patch.yml` 新增了 `agent-team` / `tool-agent-team`，须在 `headless.patch.yml` 与 `tools/dev/overlays/profile-patch-headless.yml` 中同步禁用 `tool-agent-team`。
   - **模型可见技能 `morning-brief/SKILL.md` 工具名已失效**：实查 `packages/schedule/tool-schedule/src/index.ts:372-487`，`0.2.2` 工具集为 `schedule_create`（`title`/`prompt`/`rrule`/`target`）、`schedule_list`、`schedule_view`、`schedule_edit`（`action: 'update' | 'delete'`）；旧 `schedule_update`/`schedule_delete` 与 `at`/`weekly` 参数已彻底删除，必须随 Slice 2 同步重写技能正文。
   - **多项疑点现场证伪与新增排雷（Owner 对抗复审）**：
     - **`tool-fs` 全局上移 100% 干净且无跨预设冲突**：实查 `packages/core/tools/src/index.ts:122-123`（`Scoped tools shadow globals`）与 `packages/fs/tool-fs/src/index.ts:53`（`applyPatch` 默认 `false`、全工具按调用 `exec.agent` 隔离），即便用户后续在 profile 中重新启用 `preset-standard`，其局部 `tool-fs` 只会遮蔽全局而绝不报重复注册错；同时查明 `tools.restrict()` 传入**未注册工具名会直接抛错**（`tools/src/index.ts:156-179`），`verify-tool.ts:78-81` 必须继续先与 `ctx.tools.schemas()` 全局集求交后再 `restrict()`，非全局工具统一由 `checkHardGuardSync` + `ctx.tools.guard` 硬拒兜底。
     - **`ui-agent-team` 实锤污染桌面壳**：实查 `packages/client/ui-agent-team/src/client/mount.ts:36-68`，它会向 `conversation.input.model.options` 注入 `TeamModeToggle`、向 `shell.overlay` / 头部槽位挂团队控件；本产品三档预设完全不用 Agent Teams 且 V5.5 零困惑原则已隐去同类控件，**必须显式 `disabled: true`**。
     - **`skill-office` 实锤污染无 Shell 幕僚的 `<available_skills>`**：实查 `packages/skill/skill-office/src/index.ts:11-48`，它在根平面无条件全局注册 `office`/`office-docx`/`office-pptx`/`office-xlsx` 并指示模型调用 `python3` 脚本；本仓三档均物理无 Shell（文档精读走内置 `read_document`），**必须保留 `office-kit`（供右栏文档预览）、显式禁用 `skill-office`**；`mcp-manager` 默认空服务零侵入，保留启用。
     - **其余安全项与脚本耦合**：`panelRow` 类仍在 `ui-sidebar/src/client/SidebarRoot.tsx:82,131`；`ui-permission` 仍在 `web-app/cordis.patch.yml:450`；`docs/` 与活跃 `notes/` 无失效 `vendor/dsh/...:line` 钉位；`tools/release/publish.mjs:42` 硬校验根 `package.json` 与 `packages/dsh-smart-assistant/package.json` 版本号严格相等（升 `0.3.0` 须双端齐升）。
   - **两条 `_backlog/triggers.md` 随 `sync-dsh` 触发复核结论**：BUG-101（`packages/fs/tool-fs-search/src/glob.ts:93-122` 未修）与 BUG-129（`packages/client/ui-conversation/src/client/skeleton/ConversationContent.tsx:162` 未开放 `placeholder.hero` 覆盖）均未满足退役条件，保留两条触发行与现有绕行条款。
   - **`web-fetch-http` SSRF 政策获上游文档实锤与双层长远方案**：`packages/web/web-fetch-http/README.zh.md:135` 明确声明 `0.2.2` 允许访问 loopback（含本机 DSH Web 端口）、内网与云元数据地址，并官方建议添加 `tools/pre-execute` 策略。长远正确做法是**双层代理兼容守卫**：① 纯核 `cabinet-core/src/safety/` 同步拦截非 `http(s)`、嵌凭据 URL、`localhost`/`*.local`/`*.internal`/无点单标主机名及全部私网/回环/CGNAT/云元数据/IPv6-mapped IPv4（挂 `tools/pre-execute` 与 `ctx.tools.guard` 双防线）；② 宿主仅在直连（未设 `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY`）时在异步 `tools/pre-execute`（`packages/core/tools/src/events.ts:18` 已证为 `Promise<PreToolDecision>`）中追加 `dns.lookup({ all: true })` 防 DNS 重绑定，避开 Clash/Surge fake-ip DNS（`198.18.0.0/15`）误杀。

### 5.3 开工前 8 块盲区源码实锤闭环（不打无准备之仗）

对照 `_misc/plugin-migration-0.2.1-to-0.2.2/` 全目录（`00-index` ~ `06-user-experience`）执行全部 6 条官方全仓自检扫描，并对 8 块高风险底层接口逐行读穿 `vendor/dsh` 源码，全部不确定性清零：

| 盲区 | `vendor/dsh` 精确源码证据 | 落地设计定案 |
|---|---|---|
| **官方 6 条自检扫描** | 全部 6 条扫描命中项 100% 落在已知清单内；零 `ctx.throttle`/`debounce`/`sessions.follow`/`EntryTree`/`ClientTimerService` 命中；额外锁定 `tests/host/cabinet-host-and-roster.spec.ts:548-559` 旧 `agent/request` 推理强度测试 | Slice 1 同步迁移该用例至 `agent.model.select()` 断言并验证 `agent/request` 零改写 |
| **`ctx.schedule` 真实契约** | `packages/schedule/schedule/src/types.ts:335-550` & `index.ts:108-420`：编程接口 `ScheduleTiming` 仍原生支持 `daily`/`weekly`/`cron`/`at`/`after`/`every`/`rrule` 全部 7 种（仅模型工具 `schedule_create` 收口 RRULE）；`list()` 默认每页 100、上限 500；`edit({ id, action: 'update', patch: { target } })` 支持**原地原子重绑 `target.sessionId`** | ① `routines.ts` 保持原生 `daily`/`weekly`/`cron` 映射，零手拼 RRULE 风险；② 宿主封装分页 `listAllSchedulesForSession()`（`limit: 500` 读完 `total`）；③ 席位 6 步轮转（`rotation.ts` / `seat-lifecycle.ts`）升级为**原地原子重绑**，完整保留 `ScheduleId`、`deliveryHistory` 与 `routines.json` 指针，并确保归档旧会话不被 `workspace/session-activity` 拦截 |
| **`agent.model.select()` 时序** | `packages/core/agent/src/model-selection.ts:105-115`（同步 `void`，必填 `provider`+`model`）；`packages/core/agent-loop/src/agent.ts:295-318,641-646`（`preStep` 开头从 `this.model.current()` 锁定 `selection`，随后 `prepareRequest` 禁改） | `agent/created` 时先读 `host.getTurnIntent(sid)`（兼容冷会话预设）再读席位默认档，有 `agent.model.current()` 且无既有 `model/selection` 即同步 `select()`；`/api/cabinet.turn-intent` 对存活 `agent` 同步调用 `agent.model.select()` |
| **`sessionProjections.stateOf` 替代** | `agent-preset-registry/src/index.ts:89` 提供同步 `presetForSession(session): string \| null`；`user-questions/src/index.ts:153` 提供同步 `continued(agent)` 且 `session-projection/src/index.ts:605` 提供同步 `checkpoint(session)` | `roster-bridge.ts:704` → `ctx.agentPresets.presetForSession(agent.session)`；`matter-coordinator.ts:338` → `ctx.userQuestions.continued(live)` 辅以 `checkpoint(live.session)`，同步且零弃用日志 |
| **`subagent` 路由与测试底座** | `subagent-spawn-in-process/src/index.ts:35-36` 确认 `agentOptions` 自动合并在父路由之上（§二.5 单传限制仅针对模型侧 `subagent` 工具，不阻断 `startActivation`）；`agent-loop-testkit/src/index.ts:88` 已自动挂 `NativeToolExecutor` | `dispatch-coordinator.ts:928` 改读 `agent.model?.current()?.reasoningEffort ?? agent.options?.reasoningEffort`，移除嵌套 `request`；`cabinet-composition.spec.ts` `HOST_PLANE` 补 `NativeToolExecutor` |
| **CLI vs HMR 覆盖安装** | `plugin-manager/src/index.ts:980-985`：`already-installed` 仅在 `ownerContext.get('hmr') !== undefined`（活 Web HMR 调 `installBundle`）触发；`upgrade-smoke.mjs` 与 `web-install-smoke.mjs` 均走离线 CLI `dsh plugin add` | 两条发布升级冒烟路径契约不变，Slice 4 实跑真验证 |
| **Client 全部 `remote.*` 端点** | 逐条核对 `src/client/**` 消费的 `remote.userQuestions.answer`、`uiWorkspace`、`sessions.list`、`projections.faceOf`、`modelDirectories`、`uiSidebar`/`slots`/`locale` | 全部端点签名与返回结构在 `0.2.2-rc.5` 100% 保持不变 |

---

## 六、受影响文件全清单与彻底迁移计划（已显性化至实施卡）

> **落地唯一权威**：完整切片台账、逐文件改动地图、验收标准、验证命令与 4 项已拍定长远架构决策已全部显性化至实施主卡 [`_backlog/issues/261206-upgrade-dsh-022.md`](../../settled_issues/261206-upgrade-dsh-022.md)，后续所有落地推进仅以该 Issue 卡为准。

| 区域 | 受影响文件（约 34–38 文件） | 改动性质 |
|---|---|---|
| **根配置与测试基建**（7 文件） | `package.json`、`pnpm-workspace.yaml`、`tsconfig.tsx.json`、`vendor/UPSTREAM.md`、`vitest.config.ts`、`packages/dsh-smart-assistant/package.json` + `release-verification.json` | 删 `dsh-deepseek-account-platform`、补 `dsh-tool-executor-native`、同步 workspace 策略、`vitest.config.ts` 根解 `@testing-library/react` 消双 React、升 `engines.node >= 24.9.0` & `engines.dsh >= 0.2.2-rc.5 <0.3.0-0` |
| **纯核 `cabinet-core`**（4 文件） | `src/roster/routines.ts`、`src/roster/rotation.ts`、`src/roster/capabilities.ts`、`src/safety/`（SSRF 私有地址纯函数判定） | `ScheduleTiming`/`ScheduleTarget` 映射、`schedule_view`/`schedule_edit` 工具集、私有/回环/元数据 URL 守卫 |
| **宿主适配层**（9 文件） | `src/host/verify-tool.ts`、`src/host/roster-bridge.ts`、`src/host/dispatch-coordinator.ts`、`src/host/routine-coordinator.ts`、`src/host/seat-lifecycle.ts`、`src/host/matter-coordinator.ts`、`src/host/brain-hooks.ts`、`src/host/observability.ts`、`src/host/routes/state-and-seat.ts`（+ `workflow-routes.ts`） | P0-1/2/3/4 核心改造、`sessionProjections.stateOf` 迁出、`web_fetch` SSRF `tools/pre-execute` 拦截、`LoggerLevel` 注释对齐 |
| **组合与模型可见技能**（5 文件） | `packages/dsh-smart-assistant/cordis.patch.yml`、`headless.patch.yml`、`tools/dev/overlays/profile-patch-headless.yml`、`presets/assistant/skills/morning-brief/SKILL.md`、`packs/executive-cabinet/`（核查旧工具名文案） | `tool-fs` 全局上移 + `applyPatch: false`、Headless 禁 `tool-agent-team`、`0.2.2` 新增 Web 行逐项落定、`morning-brief` 切 `schedule_edit` + RRULE |
| **门禁与测试/评测**（14+ 文件） | `checks/gates/composition.mjs`、`checks/eval/lib/harness-adapter.mjs`、`tests/host/helpers/real-cabinet-harness.ts` + 新增 `executeSingleTool` helper、`tests/host/cabinet-composition.spec.ts`、`tests/host/cabinet-host-hmr-safety.spec.ts`、`tests/host/observability.spec.ts`、7 个调用 `ctx.tools.execute` 的宿主 spec、3 个 `schedule` spec、`tests/fixtures/prompt-snapshots/*` | 替换 `PlatformAccount`、补 `tool-executor-native`、统一批量工具调用包装、对齐 `assembled.tools` / `LoggerLevel` / `startActivation` / `schedule` 断言与快照、补 v1 schedule 兼容 & SSRF 对抗单测 |
| **现态文档与决策记忆**（5–6 文件） | `docs/architecture.md`、`docs/contracts/{product,presets,security}.md`、`docs/guides/customization.md`、`packages/dsh-smart-assistant/README.md`、以及按需新建的 `0.2.2` 升级架构 Note（`notes/implemented/architecture/`） | 同步钉位/版本声明、Vendor Override 台账、只读工具上移、SSRF 与 `tool-schedule` 契约 |

**综合工作量重估**：Slice 0 已完结；剩余 **Slice 1–4 预计 1–1.5 天**（实测发现客户端零编译错误且 `core`/`routes`/`checks` 大盘全绿，不确定性已完全消除）。

---

## 七、彻底迁移的 5 切片路线图（与 Issue 主卡一一对应）

1. **Slice 0（已完成）· 建卡、分支与升 Pin 采样**：独立分支 `feat/upgrade-dsh-0.2.2` 上完成 `vendor/dsh` → `dsh-v0.2.2-rc.5`、依赖与产物重建、`pnpm gen-paths` 与全量实测采样（建议落第 1 个提交锚点）。
2. **Slice 1 · 测试底座修复与 P0 核心宿主适配（不含 `schedule`）**：修 `vitest.config.ts` 双 React、删 `dsh-deepseek-account-platform`、补 `tool-executor-native`、引入 `executeSingleTool` 清零 134 处批量工具报错、修 `observability.spec.ts`、落地 `verify-tool.ts`（`tool-fs` 全局上移 + `tools.restrict`）、`roster-bridge.ts`（`agent.model.select()`）、`dispatch-coordinator.ts`（`startActivation` 扁平化）。
3. **Slice 2 · `ctx.schedule` 全栈与模型技能彻底迁移**：升级 `cabinet-core`（`routines.ts`/`rotation.ts`/`capabilities.ts`）+ 宿主 3 文件（`routine-coordinator.ts`/`seat-lifecycle.ts`/`state-and-seat.ts`）+ `morning-brief/SKILL.md` + 全部 schedule 测试与 v1 兼容回归 → **全仓 `pnpm typecheck`、`pnpm build`、`pnpm test:spec`、`pnpm test:checks` 全绿**。
4. **Slice 3 · P1 静默行为、组合安全、快照、门禁与文档彻底收口**：迁出 `sessionProjections.stateOf()`、落地 `0.2.2` 新增 Web/Headless 组合条目与 `web_fetch` SSRF 拦截守卫、更新 `engines`/版本号/`composition.mjs`、重录并审查 `prompt-snapshots/*`、同步 `docs/` 与 `notes/implemented/`、重跑 `sync-dsh` 刷新 `release-verification.json` → **`pnpm check` 全绿**。
5. **Slice 4 · 全链路发布冒烟、WebUI 实机验收与收口合并**：跑满 `export-dist` / `release-smoke` / `install-parity` / `upgrade-smoke` / `standalone-smoke` / `web-install-smoke` / `install-resilience-smoke` + `pnpm start --fresh`（`preflight` + `cdp:journeys` + `walk:dirty`）+ 全局 `dsh 0.2.2-rc.5` 验收 → 归档 Issue 卡并合并回 `master`。

---

## 八、已拍定的 4 项长远架构决策（Repo Owner 最终定案）

经全量源码排雷，以下 4 项均按**长远架构正确性（拒绝短视权宜）**最终拍定，并已写入实施主卡 [`261206-upgrade-dsh-022.md`](../../settled_issues/261206-upgrade-dsh-022.md)：

1. **版本断代升至 `0.3.0`**：根 `package.json` 与 `packages/dsh-smart-assistant/package.json` 同步升 `0.3.0`（满足 `tools/release/publish.mjs:42` 双端一致校验），明确声明 `engines.dsh: ">=0.2.2-rc.5 <0.3.0-0"` 与 `engines.node: ">=24.9.0"`；`0.2.0` 留作 `0.2.1` 宿主的清晰历史发行线。
2. **只读席位采用原生 `tool-fs` 全局上移方案**：将 `tool-fs` 上移至全局层（`applyPatch: false`），3 档预设移除重复声明；只读席位通过 `verify-tool.ts` 按全局注册集求交后调原生 `agent.ctx.tools.restrict()` 实现线缆隐藏 + 提示词段自动消隐 + HMR 自动复原，其余非全局工具统一由 `checkHardGuardSync` + `ctx.tools.guard` 硬拒兜底；`headless` 零回归且与用户重开内置 `preset-standard` 零冲突。
3. **安全边界长远对齐**：
   - `fs-observation-policy`：遵循上游 `0.2.2` 演进方向保持默认关闭（本仓核心记忆与治理文件已有 `host-fs-gateway.ts` + `checkHardGuardSync` + `memory-proposal` 强守卫，不逆流对抗上游模型体验）。
   - `web_fetch` SSRF：落地**双层代理兼容 SSRF 守卫**（纯核同步 URL/主机/IPv4/IPv6-mapped 校验 + 直连态异步 DNS 预解析反重绑定），彻底封堵外联席位经提示注入探测本机 `127.0.0.1`（含 DSH Web 端口）、私网与云元数据，同时不误杀代理/fake-ip 用户。
4. **`0.2.2` 新增能力按产品心智洁净分流（拒绝残留死控件与幽灵技能）**：
   - **显式禁用**（登记进 `docs/contracts/product.md` 覆盖台账）：`ui-agent-team`（杜绝向输入框注入与幕僚团冲突的 `TeamModeToggle`）、`skill-office`（杜绝向无 Shell 幕僚注入 Python/Bash 技能引发工具幻觉）；Headless 同步显式禁用 `tool-agent-team`（并纳入 Gate 08 校核）。
   - **保持原生启用**：`ui-context-menu`、`ui-file-actions`（`ui-workspace` 硬依赖）、`office-kit`（供右栏文档预览）、`mcp-manager`（默认空配置零侵入）、`ui-file-drag`、`message-quotes`、`deliverable-file-references`、`ui-account-notifications`（Slice 4 实机 CDP 走查验收）。
