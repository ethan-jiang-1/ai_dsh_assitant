# Agent Note: 静默运行铁律——启动与运行态不把自找的授权弹窗丢给用户

Status: implemented

## Problem

本仓面向企业管理者与独立高管，不是开发者。DSH 原生沙箱授权弹窗（读写或执行越出会话 workspace 时出现）是英文、术语密集，而且出现的时机恰恰是用户正在等结果的时候。非技术用户看到它，第一反应是慌张、不知道该怎么选；一次弹窗就能把一次正常任务变成一次「系统出事了」的体验事故。

这个弹窗不是产品设计出的决策点，而是插件把某个操作落到了 DSH 不再默认授权的根之外、由沙箱规则补问用户的结果。它反复在开发与运行中出现：跨库任务把会话开在错误的 workspace、向受管数据根落产物、临时文件写到根外，都会撞上。每次撞上都在用户侧付一次惊吓成本，而技术侧的问题本来可以在设计时避开。

## Decision

产品契约 P0「静默运行（零自找授权）」：安装、bootstrap、首次开档与运行态的插件自行操作一律先落在 DSH 不再询问的受管根内——会话 workspace（`header.cwd`）、cabinet 数据根（`<cabinetHome>/`，默认 `<dshHome>/cabinet/`）与工作台 `<deskDir>/`、显式配置的 `authorizedDirs`。方案要越出这些根，就改设计（在目标 workspace 开会话、产物落 workspace/desk、走宿主门面或工具、事先在配置里声明根），不把「点允许」做成正常流程的一步。定义住 [`docs/contracts/product.md`](../../../docs/contracts/product.md) 的 P0，安全侧边界住 [`docs/contracts/security.md`](../../../docs/contracts/security.md) 的「双防线挂载与防误弹窗」。

写根为什么是会话的 `header.cwd`、跨库任务为什么要在目标库开会话，归 [`process/2026-12-01-cross-repo-audit-workspace-root.md`](../process/2026-12-01-cross-repo-audit-workspace-root.md) 所有；本文拥有其上的产品原则与例外边界。

**例外是有意的、最小的、可审计的**：

- 主人明确要求的根外操作（当轮、一次性，不是插件自找）；
- 设计内安全审批：Lite-IFC 跨密级外发（`confidentialRead`）与 Sentinel `external-approval`；
- 极端且无安全替代路径、不可逆/高影响的一次性操作。

例外请求必须具备：有意（不是常规流程的必经步骤）、中文可懂（说明要做什么、为什么、后果）、可审计（原生审批记录与 `audit/ifc-approvals.jsonl` 留痕）。常规流程不得依赖例外。

**这不是安全边界变更**：沙箱、硬拒先于审批卡、`WriteApprover` 的五条件窄范围静默放行、设计内的跨级审批全部保留；禁止 `danger-full-access`、放宽 profile 或通用自动放行。要点是让插件不去撞沙箱边界，而不是把边界拆掉。

**机械守卫**：冻结旅程 `J1–J12` 结束时扫描所有会话 JSONL，出现任意 `approval/asked` 原生授权事件即红（`verifyFrozenJourneyDiskAndLogs`）；`tests/checks/frozen-journeys-core.test.ts` 以注入一条 `approval/asked` 的负例锁住断言不退化为跳过。

**维护侧同样零自找授权**：DSH 的 `plugin_manager` 工具对每个 action（含 `list_plugins`）都先走 `danger-full-access` 提权并弹原生授权卡，它不是只读状态 API。这是 DSH 原生 `dsh-plugin-manager` 的契约（Standard/PTC/Creator 预设提供，非本插件；见 [`plugin-manager` README](../../../vendor/dsh/packages/boot/plugin-manager/README.md)）。启动/巡检只走 `pnpm start`，挂载状态看 preflight 的 `pluginInventory` 行、`cordis_inspect` 或 profile 文件；入口 [`dev-startup`](../../../.agents/skills/dev-startup/SKILL.md) 保持 model-invocable，`tests/checks/startup-approval-guidance.test.ts` 锁住这条可见性与警告。

## Alternatives considered

**把原生审批弹窗翻译或美化**——否决。它仍要求用户在不知道上下文的情况下替系统做授权决定；原生 UI 不在本仓可维护的界面面内，伏击点还在。

**通用自动点「允许」、默认 `danger-full-access` 或放宽 profile**——否决。它把一次授权变成永久敞开的权限，放大爆炸半径并击穿安全契约；`WriteApprover` 只在已授权根内、五条件全满足时静默放行，不是通用许可。

**越界就静默拒绝或静默截断**——否决。把惊吓换成莫名失败同样无法让用户理解发生了什么；极端场景仍应有意识地请求授权。

**只写进合同、不升为常驻规则**——否决。仓库此前已有 `WriteApprover`、写预算自动放行、禁用权限 UI、安全契约「防误弹窗」等点状缓解，但没有任何一处让每个未来的设计先看见这条原则，所以反复复发。常驻规则 + 合同 + 决策 note + 可观察断言才让它成为设计约束。

**关闭 DSH 的审批服务或隐藏全部审批 UI**——否决。会连带杀掉设计内的跨级安全审批，安全模型崩坏。

**强制所有会话 cwd 固定为 desk**——否决。破坏跨库任务；DSH 会话创建后的写根固定为 `header.cwd`，会话内改不了。

## Consequences

每个新功能在设计时先回答「操作落在哪个受管根」；落在根外就改设计而不是加审批。用户只会看到有意设计、中文可懂的安全决策，不会因为插件自身实现摩擦而被英文沙箱弹窗拦住。

代价：真正需要用户把关的跨级/外发场景仍然会请求审批（Lite-IFC / Sentinel），这是所有者明确允许的例外；`J1–J12` 的零审批断言会让任何把常规旅程推进审批弹窗的改动变红，改动者必须显式说明这是有意的设计内审批或修掉它。

## Testing

- `pnpm exec vitest run tests/checks/frozen-journeys-core.test.ts` — 9/9 passed（零审批正例 + 注入 `approval/asked` 的负例）。
- `pnpm exec oxlint --type-aware --disable-nested-config --deny-warnings probes/cdp/frozen-journeys-core.ts probes/cdp/webui-frozen-journeys.ts tests/checks/frozen-journeys-core.test.ts` — 0 errors。
- `pnpm e2e` — 双端构建后 `J1–J12` 全绿，`approvalAsks=0`、`consoleProblems=0`、`exceptions=0`、`failedRequests=0`。
- `pnpm verify` — Gate 13/15/16 全绿；Gate 11 红是既有的 `_dist/安装手册.md` provenance 漂移（`packages/dsh-smart-assistant/src/host/ifc-hooks.ts` 自记录构建后变更），本次未触该文件。
- `pnpm check` — build / typecheck / lint / dup 全绿；测试 889/890，唯一失败为 `tests/client/assembled-web-boot.spec.ts` 的品牌名断言（单独重跑 11/11 绿，与本次改动无关）。
- `pnpm exec vitest run tests/checks/startup-approval-guidance.test.ts` — 2/2 passed（`dev-startup` 可见 + `plugin_manager` 警告正例；hidden 文本负例见红）。
- `pnpm check:quick` — build / typecheck 5/5 / lint / dup / verify:fast 17/17 全绿；`pnpm test:checks` — 52 文件 501/501；`pnpm verify` — 17/17。
