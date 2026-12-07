---
status: 已结
opened: 2026-12-07
---

# 收口卡：打磨 DSH 0.2.2 探索测试探针与几何巡检的顺手度与覆盖盲区

> 立卡：2026-12-07 ｜ 结案：2026-12-07 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 3 个切片全量落地，单测正反负控、实机 Chrome 原语烟测、`pnpm dev:probe` 活态/离线双模对账、`pnpm check` 与 `pnpm check:ui`（含主动焦点环遍历与 `390×844` 移动端）全绿，`vendor/dsh` 绝对零改动 ｜ 可关闭：是 ｜ 授权来源：用户本轮明确指令「按你的判断来落地吧，我同意开工」

**问题与期望结果：** 落地 DSH 0.2.2 原生测试与探针能力（`684e279`）后，在第二轮实机 Chrome CDP 探索测试（产出并已归档 [BUG-464](../fixed_bugs/BUG-464-automations-active-filter-tab-hijacked-by-new-btn-guard.md)–[BUG-476](../fixed_bugs/BUG-476-memory-hub-quick-bar-crushes-input-on-mobile.md)）中验证：`ringCutBy`、`prefix-proxy.mjs`、`pluginInventory/list` 活态侦测均直接立功，但面向一线探索式 Toolsmithing 仍存在 5 处实证摩擦与覆盖盲区（含 `cdp-driver.mjs` `send()` 未清理 `setTimeout` 导致脚本退出挂起 20s）。期望在零外部重包（不引入 Playwright）与零触碰 `vendor/dsh/` 的前提下，按 3 个垂直切片补齐极薄探索原语、主动焦点环与 `390×844` 移动端巡检、以及 `pnpm dev:probe` 跨源业务对账。
**当前情况：** 全部 3 个切片均已落地、验收并同步现态文档，结案归档。

## 外部结果三要素

- **触发**：2026-12-07 第二轮 DSH 0.2.2 探索测试实战（`BUG-464`–`BUG-476`）暴露出临时 CDP 探索脚本反复手拼转义字符串、退出时定时器泄漏挂起、`walk:dirty` 焦点环检查因未主动键盘聚焦而空转、缺少 `390×844` 窄屏输入框压扁守卫、误点原生 `pickDirectory` 锁死 CDP 20s，以及 `dev:probe` 缺乏跨源定时提醒/事项计数对账。
- **用户/维护者得到**：
  1. 零重依赖、项目无关的 `cdp-driver.mjs` 探索原语（`evalFn` / `waitFor` / `fillControl` / `pressShortcut` / `drainDiagnostics` + `send()` 定时器防泄漏）与 Cabinet 薄工具箱 `probes/cdp/explore-kit.mjs`（一键 `auditCurrentPage` + 原生系统弹窗按钮防死锁 `safeClick`）；
  2. `geometry-invariants.mjs` + `webui-ux-walk.mjs` 升级为主动焦点环遍历（覆盖 `.dsha-board-item`、`.dsha-reader-tab` 等）+ `390×844` 移动端抽屉与输入框防压扁不变量，杜绝 `BUG-471`/`BUG-476` 类回归假绿；
  3. `pnpm dev:probe` 增加离线 + 活态双模跨源业务对账（宿主原生日程 vs `/api/cabinet.state` 露出数、活跃事项 vs 活会话），秒级暴露 `BUG-466` 类静默脱节。
- **完成条件**：3 个切片全部落地并配红→绿单测负控，`probes/cdp/README.md` 与 `docs/testing.md` 现态同步，`pnpm check`、`pnpm check:ui` 与实机 `pnpm dev:probe` 全绿，`vendor/dsh/` 零改动。

## 已知与未决

- **历史 ADR 与否决边界核对**：已查 [`docs/testing.md`](../../../docs/testing.md) §五–§八、[`docs/policy.md`](../../../docs/policy.md)、[`_backlog/triggers.md`](../../triggers.md) 与已否决路线 [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)——严守不引入 Playwright/Puppeteer、不加覆盖率 KPI、不引入 VLM 自动判绿、全层禁无条件 retry、零新增独立 Gate 编号、零触碰 `vendor/dsh/`。
- **分层边界核对**：
  - `probes/cdp/cdp-driver.mjs` 与 `tools/dev/dev-probe-core.mjs` 保持 100% 跨仓通用、零 Cabinet 业务词耦合；
  - Cabinet 专用扫描/弹窗守卫落 `probes/cdp/explore-kit.mjs`（纳入 `tsconfig.scripts.strict.json`），Cabinet 专用对账落 `tools/dev/dev-probe-adapter.mjs`；
  - 生产态 `pickDirectory` 交互零改动，仅 CDP 探索工具层加显式防误点护栏。
- **Note 去向判断**：内部 QA/探针工程顺手度打磨，不新增架构决策，记 `去向：none`，现态文档已同步 [`probes/cdp/README.md`](../../../probes/cdp/README.md) 与 [`docs/testing.md`](../../../docs/testing.md)。

## 验收标准

1. **Slice 1**：`cdp-driver.mjs` 提供 `evalFn` / `waitFor` / `fillControl` / `pressShortcut` / `drainDiagnostics` 且修复 `send()` 定时器泄漏；`explore-kit.mjs` 提供 `safeClick`（默认拦截原生系统目录弹窗按钮）与 `auditCurrentPage`；`tests/checks/cdp-explore-kit.test.mjs` 含正反例与负控测试全绿。
2. **Slice 2**：`geometry-invariants.mjs` 提供 `evaluateFocusRingSweep` 与移动端 `<input>` 压扁守卫，配 `tests/checks/geometry-invariants.test.mjs` 红→绿正反单测；`webui-ux-walk.mjs` 接入共享扫描、覆盖 `.dsha-board-item`/`.dsha-reader-tab` 焦点环遍历及 `390×844` 移动端视口，`pnpm check:ui` 全绿。
3. **Slice 3**：`pnpm dev:probe` 在离线与活态均输出 `Cabinet Reconciliation` 跨源对账行，遇日程漏显或孤儿事项显式标 `[DRIFT]`；`tests/checks/dev-tab-probe.test.mjs` 含一致与漂移双分支回归全绿；`probes/cdp/README.md` 与 `docs/testing.md` 同步更新且通过 Gate 13。
4. **总约束**：零新增外部依赖，零触碰 `vendor/dsh/`，`pnpm check`（typecheck + 全量 Vitest + 17/17 门禁）与 `pnpm check:ui` 全绿。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| Slice 1 | `cdp-driver.mjs` 5 原语与 `send()` 定时器止漏 + `explore-kit.mjs`（`safeClick` / `sweepFocusRingClips` / `auditCurrentPage`）+ 单测 | 已落地 | [`probes/cdp/cdp-driver.mjs`](../../../probes/cdp/cdp-driver.mjs)、[`probes/cdp/explore-kit.mjs`](../../../probes/cdp/explore-kit.mjs)、[`tsconfig.scripts.strict.json`](../../../tsconfig.scripts.strict.json)、[`tests/checks/cdp-explore-kit.test.mjs`](../../../tests/checks/cdp-explore-kit.test.mjs)（3 用例全绿）；实机 Chrome 烟测 2.0s 跑完即退零悬停（`skipped:"native-os-dialog"`, `echoed:"\`backticks\`:中文OK"`, `pressShortcut` 开搜索 + `fillControl` 填词 + `auditCurrentPage` 0 违规） |
| Slice 2 | `geometry-invariants.mjs` 主动焦点环遍历与 `390×844` 移动端输入防压扁 + `webui-ux-walk.mjs` 共享接入 | 已落地 | [`probes/cdp/geometry-invariants.mjs`](../../../probes/cdp/geometry-invariants.mjs)、[`probes/cdp/webui-ux-walk.mjs`](../../../probes/cdp/webui-ux-walk.mjs)、[`tests/checks/geometry-invariants.test.mjs`](../../../tests/checks/geometry-invariants.test.mjs)（7 用例含 `BUG-471`/`BUG-476` 负控全绿）；`pnpm walk:dirty` 实跑全绿（记忆面板 `focus-ring-sweep checked:4 clipped:[]`、阅读器 `focus-ring-sweep checked:3 clipped:[]`、`390×844` 移动端 `mobileInputsChecked:2 focusSweepChecked:1 violations:[]`） |
| Slice 3 | `dev-probe-core.mjs` / `dev-probe-adapter.mjs` 跨源业务对账 + 单测 + 现态文档同步 | 已落地 | [`tools/dev/dev-probe-core.mjs`](../../../tools/dev/dev-probe-core.mjs)、[`tools/dev/dev-probe-adapter.mjs`](../../../tools/dev/dev-probe-adapter.mjs)、[`tests/checks/dev-tab-probe.test.mjs`](../../../tests/checks/dev-tab-probe.test.mjs)（5 用例含一致/漂移负控全绿）、[`probes/cdp/README.md`](../../../probes/cdp/README.md)、[`docs/testing.md`](../../../docs/testing.md)；实机 `pnpm dev:probe` 输出 `Cabinet Reconciliation (live): schedules(nativeInScope=1, cabinetVisible=1, delta=0) · matters(active=12, withSession=12, orphan=0)`，离线 `--no-fetch` 输出 `Cabinet Reconciliation (offline): schedules(diskActive=1, inScope=1) · matters(active=12, withSession=12, orphan=0)` |

## 仍未取

- 无；全部 3 个切片、`pnpm check`、`pnpm check:ui` 与实机 `pnpm dev:probe` 均已实跑通过。
