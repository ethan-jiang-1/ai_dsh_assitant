---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-310：`webui-ux-walk.mjs` `NAV` 选择器漏匹配行动看板 `dsha-home-anchor`，`url` 模式静默跳过专事/阅读器巡检却报绿，`Undo` 未现亦假通过

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（`NAV` 仍盯着旧 `WorkspaceBrowser` 的 `[class*="panelRow"]`，无法从「我的幕僚」切回首页；又因两步均设 `optional: true`，全部检查空跑仍输出 `walk: green`）｜发现：2026-12-04（源码深度审计（`probes/cdp/webui-ux-walk.mjs`、`action-board.ts`））｜状态：排查中

## 现象与现场证据

1. [webui-ux-walk.mjs](../../../probes/cdp/webui-ux-walk.mjs#L274,L692-L721) 定义 `NAV = '[class*="panelRow"], [data-testid="dsha-footer-utils"] button'`，但 [action-board.ts](../../../packages/dsh-smart-assistant/src/client/action-board.ts#L104) 的主理人入口是 `dsha-home-anchor`（含类名 `dsha-home-anchor`）。
2. `pnpm walk <url>` 模式下切回主理人与展开专事/阅读器均失败，却因第 691 与 714 行的 `{ optional: true }` 记空检查以 exit 0 通过；此外第 604–606 行 `undoClick?.found === false` 时直接赋 `undoRevertedOnDisk = true`。

## 根因（读码确认）

- V5 行动看板上线后 `webui-ux-walk.mjs` 顶层导航选择器与空可选容错逻辑未随同步。

## 复现

1. 在带活专事与交付物的 dev 实例运行 `pnpm walk <url>`。
2. 检查产出 `report.json` 中 `专事 · 进展与成果与交接轨` 与 `右栏 · 溯源阅读器` `checks` 为空数组却总评 `walk: green`。

## 修复方案（候选，未选定）

- **方案 A**：将 `[data-testid="dsha-home-anchor"]` 纳入 `NAV`（并精准用 `data-testid` 点击回归与看板行）；仅在真实没有活跃专事/交付物时才允许 `optional` 跳过，且 `undoClick?.found === true` 必须为真判条件。
- **方案 B**：同步对 `--dirty-seed` 的交付阅读器直达链路做显式失败报错而不是静默 fallback（代价：立即可露出看板跳转回归）。

## 修好定义

- 按 Slice 1 根因修复基础设施、测试跑器、Eval、门禁、探针或发包链路，补齐互补反例并经 checks 门禁套验证通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 1）
- 关联验证套件：[tests/checks/](../../../tests/checks/README.md) · [checks/gates/](../../../checks/gates/shared.mjs) · [checks/test/run.mjs](../../../checks/test/run.mjs) · [checks/eval/](../../../checks/eval/lib/harness-adapter.mjs)
- 验证结果：`pnpm test:checks` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke`；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
