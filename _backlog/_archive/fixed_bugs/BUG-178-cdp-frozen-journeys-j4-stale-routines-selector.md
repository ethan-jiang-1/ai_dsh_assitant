---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-178：`pnpm cdp:journeys` 在 J4 因侧栏按钮已改名为「流程规则」而等待旧选择器「常规流程 / Routines」超时失败

> 严重级别：P1（CI 阻塞级 Plane 3 冻结浏览器旅程门禁不可用）｜发现：2026-12-03（Charter c5 实机复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`webui-frozen-journeys.mjs`](../../../probes/cdp/webui-frozen-journeys.mjs#L292) 作为 [`docs/testing.md`](../../../docs/testing.md) 规定的 CI 阻塞级冻结端到端旅程测试（`pnpm cdp:journeys`），在 J4 仍尝试点击 `button[aria-label="常规流程"], button[aria-label="Routines"]`，而客户端侧栏导航项已改名为「流程规则 / Flow rules」，导致 J1–J3 通过后在 J4 必现 15s 超时失败（连带使 J5 永不执行）。

## 现象与现场证据

2026-12-03 实跑 `node probes/cdp/webui-frozen-journeys.mjs --json`：

```text
Command exited with code 1.
webui-frozen-journeys: FAIL — Error: CDP timeout waiting for "selector J4 open Routines sidebar panel" after 15000ms
    at waitFor (file:///Users/bowhead/ai_dsh_assitant/probes/cdp/frozen-journeys-core.mjs:560:11)
    at async Object.click (file:///Users/bowhead/ai_dsh_assitant/probes/cdp/frozen-journeys-core.mjs:569:5)
    at async file:///Users/bowhead/ai_dsh_assitant/probes/cdp/webui-frozen-journeys.mjs:292:5
dom diag: {"title":"私人主理人 — DSH 本地构建","text":"私人幕僚台\n新会话\n⌥\n⌘\nN\n私人主理人\n记忆与成果\n流程规则\n我的幕僚\n自动化任务\n..."}
```

DOM 中侧栏按钮实际文本为 `流程规则`，不存在 `常规流程` 或 `Routines`。

## 根因（读码确认）

1. [`routines-panel.ts`](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts#L90) 的 `registerRoutinesPanel` 已将侧栏导航标签改名为 `label: () => tr('流程规则', 'Flow rules')`（对应提交 `684ee55` / `07e3924` 对齐「流程规则」命名）。
2. [`webui-frozen-journeys.mjs`](../../../probes/cdp/webui-frozen-journeys.mjs#L292) 未同步更新，仍硬编码等待 `button[aria-label="常规流程"], button[aria-label="Routines"]`。
3. 附带不一致：[`routines-panel.ts`](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts#L46) 面板根节点 `<section>` 的 `aria-label` 仍残留为 `tr('常规流程', 'Routines', lang)`，与第 51 行标题 `流程规则` 及第 90 行侧栏 `流程规则` / `Flow rules` 不一致。

## 复现

1. 确保存在基础 dev profile（`bash tools/dev/setup.sh`）。
2. 执行 `pnpm cdp:journeys --json`（或 `node probes/cdp/webui-frozen-journeys.mjs --json`）。
3. 观察 J1–J3 完成后，J4 在 `probes/cdp/webui-frozen-journeys.mjs:292` 等待 `"selector J4 open Routines sidebar panel"` 15000ms 超时退出码 `1`。

## 修复方案（候选，未选定）

- **方案 A（更新冻结旅程选择器并统一面板 `aria-label`）**：
  - 将 `webui-frozen-journeys.mjs:292` 更新为匹配 `button[aria-label="流程规则"], button[aria-label="Flow rules"]`（或复用 `webui-ux-walk.mjs` 按文案/面板 ID 定位的模式），同时将 `routines-panel.ts:46` 的 `<section>` `aria-label` 对齐为 `tr('流程规则', 'Flow rules', lang)`。
  - **代价**：最小外科手术改动，但若未来再次调整用户可见文案仍可能耦合（`registerNavPanel` 若无稳定 `data-testid` 则选择器随文案变动）。
- **方案 B（为导航项或侧栏查询引入与文案解耦的稳定标识）**：
  - 在不改动 `vendor/dsh` 的前提下，检查 DSH 原生侧栏按钮渲染属性或由 `webui-frozen-journeys.mjs` 通过图标 `dsha-nav-routines-badge` / `CABINET_ROUTINES_PANEL_ID` 辅助锚定，并同步 `routines-panel.ts:46` `aria-label`。
  - **代价**：需确认 `dsha-nav-routines-badge` 在 0 条启用例程时不渲染时的兜底匹配逻辑，改动略多于方案 A。

## 修好定义

1. `routines-panel.ts` 根节点 `aria-label` 与标题/侧栏导航统一为 `流程规则` / `Flow rules`；
2. `probes/cdp/webui-frozen-journeys.mjs` J4 点击新导航项并命中内部 `[role="switch"]`，全链路 `pnpm cdp:journeys` 绿灯退出 0。

## 验收证据

- [routines-panel.ts](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts): 更新 `<section aria-label>` 为 `流程规则` / `Flow rules`。
- [webui-frozen-journeys.mjs](../../../probes/cdp/webui-frozen-journeys.mjs): 更新 J4 选择器为 `button[aria-label="流程规则"], button[aria-label="Flow rules"]` 及开关内部 `[role="switch"]`。
- 实机 Chrome CDP 验证：`pnpm cdp:journeys` 通过全部 5 个冻结旅程（J1–J5，`consoleProblems=0`, `exceptions=0`）。
