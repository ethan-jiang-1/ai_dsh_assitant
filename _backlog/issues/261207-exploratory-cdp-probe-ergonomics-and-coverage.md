---
status: 推敲中
opened: 2026-12-07
---

# 推敲：打磨 DSH 0.2.2 探索测试探针与几何巡检的顺手度与覆盖盲区

> 立卡：2026-12-07 ｜ 状态：推敲中 ｜ 类型：Task ｜ 可关闭：否 ｜ 毕业：未定

**问题与期望结果：** 落地 DSH 0.2.2 原生测试与探针能力（`684e279`）后，在第二轮实机 Chrome CDP 探索测试（产出 [BUG-464](../bugs/BUG-464-automations-active-filter-tab-hijacked-by-new-btn-guard.md)–[BUG-476](../bugs/BUG-476-memory-hub-quick-bar-crushes-input-on-mobile.md)）中验证：`ringCutBy`、`prefix-proxy.mjs`、`pluginInventory/list` 活态侦测均直接立功，但面向一线探索式 Toolsmithing 仍有 5 处明显摩擦与覆盖盲区。期望在保持零外部重包（不引入 Playwright）的前提下，补齐极薄探索原语与巡检覆盖，使后续探索轮次顺滑、无转义踩坑且能自动捕获移动端与跨源数据漂移。
**当前情况：** 5 处实证摩擦与改进方向已全部在实机探索中复现确认；本轮按用户指令先登记入推敲卡，不阻断 `BUG-464`–`BUG-476` 的修复收口。
**未决问题：** 5 项改进是一次打包落地还是按优先级拆为两片（先落地 `cdp-driver` 探索原语 + 共享 `auditCurrentPage`，再扩 `walk:dirty` 移动端矩阵与 `dev:probe` 业务对账）。
**下一步：** 等待用户确认排期与范围后翻为 `待落地` 实施。

## 已知与未决

- **历史 ADR 与否决边界核对**：已查 [`docs/testing.md`](../../docs/testing.md) §五–§八、[`docs/policy.md`](../../docs/policy.md) 与已否决路线 [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)——严守不引入 Playwright、不加覆盖率 KPI、不引入 VLM 自动判绿、全层禁无条件 retry、零触碰 `vendor/dsh/`。
- **实证来源**：2026-12-07 第二轮 DSH 0.2.2 探索测试实战（详见同日提交的 [BUG-464](../bugs/BUG-464-automations-active-filter-tab-hijacked-by-new-btn-guard.md)–[BUG-476](../bugs/BUG-476-memory-hub-quick-bar-crushes-input-on-mobile.md)）。

## 方案与取舍

围绕实战暴露的 5 处摩擦点，提出零重依赖的极薄增强方案：

1. **`probes/cdp/cdp-driver.mjs`（或薄辅助 `explore-kit.mjs`）补 5 条探索高频原语**：
   - `evalFn(fn, ...args)`：函数序列化传参，彻底消灭手拼 JS 模板字符串嵌套反引号引发的 `SyntaxError`；
   - `waitFor(fn, opts)`、`fillControl(sel, value)`（封装 React controlled `input`/`textarea`/`select` 原型 setter + 事件派发）、`pressShortcut(code, modifiers)`；
   - `drainDiagnostics()`：按步骤增量清空并归属 `consoleProblems` / `exceptions` / `failedRequests`，不再全部混在脚本末尾。
2. **打通 `geometry-invariants.mjs` 浏览器端采集与评估为“一键扫当前页”**：
   - 抽出共享的浏览器端 `collectPageGeometry` snippet 与 `auditCurrentPage(browser, opts)`，让 `webui-ux-walk.mjs` 与任意临时 Toolsmith 探索脚本共用同一份 9 项几何 + `ringCutBy` + 8 语言文本纯度扫描逻辑。
3. **扩大 `walk:dirty` 对 `ringCutBy` 与 DSH 0.2.2 `< 768px` 移动端抽屉的覆盖**：
   - 将 `ringCutBy` 焦点遍历范围扩至左栏 `.dsha-board-item`、右栏 `.dsha-reader-tab` 与表单控件（避免 `BUG-471` 类回归假绿）；
   - 将 `390×844` 移动端抽屉视口纳入可选或常规探索矩阵（捕获 `BUG-476` 类窄屏输入框压扁问题）。
4. **防堵原生系统弹窗（`pickDirectory`）锁死 CDP 会话**：
   - 在探索文档与 `explore-kit` 中显式标注并支持跳过/可观测化触发 macOS 原生系统弹窗的按钮，或提供非阻塞提示防止 `Runtime.evaluate` 20s 级联超时。
5. **`tools/dev/dev-probe-adapter.mjs` 增加轻量跨源业务计数对账**：
   - `pnpm dev:probe` 除进程/锁/Fiber 外，顺手输出一行轻量对账（如宿主原生 `schedule` 活跃数 vs `api/cabinet.state` 可见定时提醒数、活跃事项数 vs 活会话数），第一时间暴露 `BUG-466` 类静默脱节。

## 验收标准

1. `cdp-driver.mjs` / `explore-kit.mjs` 提供 `evalFn` / `waitFor` / `fillControl` / `pressShortcut` / `drainDiagnostics`，配 `tests/checks/` 单测覆盖。
2. `auditCurrentPage` 复用 `geometry-invariants.mjs` 评估核，`webui-ux-walk.mjs` 接入共享采集逻辑且覆盖 `.dsha-board-item` / `.dsha-reader-tab` 焦点环遍历与 `390×844` 视口。
3. `pnpm dev:probe` 输出跨源定时提醒/事项计数对账，配 `tests/checks/dev-tab-probe.test.mjs` 回归。
4. 零外部新增依赖，零触碰 `vendor/dsh/`，`pnpm check` 与 `pnpm check:ui` 全绿。

## 关闭条件

- 经用户拍板确定落地范围并完成实施验收，或明确决定暂缓/拆分后按 `_backlog/issues/README.md` 归档至 `settled_issues/`。
