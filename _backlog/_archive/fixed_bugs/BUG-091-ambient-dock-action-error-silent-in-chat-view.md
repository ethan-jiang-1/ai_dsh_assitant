---
status: 已修
severity: P1
opened: 2026-11-29
---

# BUG-091：主对话视图操作 Ambient Dock（忽略 / 确认 / 拆解 / 关闭）失败时静默吞错、对话界面零报错反馈

> 严重级别：P1（重要）｜发现：2026-11-29｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check`（85 tests / 17 gates）与实机无头 Chrome CDP 断网验证（主对话内联 `role="alert"` 可关闭错误胶囊即时呈现）｜去向：none（错误反馈对齐既定 UI 规范）
> 可关闭：是

## 症状

用户在主理人对话界面点击输入区下方 Ambient Dock 按钮（「交给主理人拆解」「忽略」「确认」「撤回」「关闭中断任务 ×」）时，如果请求失败（如网络断开或服务端返回错误），当前对话界面不会显示任何错误条或提示，旧胶囊原封不动留着，用户无法得知操作为何无效（实机 CDP 证据：`runtime/tmp/v4-v3-elastic-ux/elastic-v3-report.json` `V2_Dock.v2OfflineDismissInChat`：`inboxStillThere: true`、`anyVisibleErrorAlert: []`）。

## 根因（已确认）

[ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts) 的 `run(work)` 在 `.catch(...)` 中此前仅调用 `store.setError(...)`。但 `state.error` 仅在关闭状态的 [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 主面板顶部横幅里渲染，`CabinetAmbientDock` 本身在主对话视图没有任何内联错误显示。

## 复现

1. 打开主理人活跃会话且下方已浮出 Inbox 到达或记忆提案胶囊。
2. 通过 Chrome DevTools 将网络设为 Offline。
3. 点击 `[data-testid="dsha-dock-inbox-dismiss"]`（「忽略」/ `Dismiss`）或 `确认`，观察画面毫无反馈。

## 修复关联

- [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts)（增加本地 `dockErr` 内联可关闭 `role="alert"` 错误胶囊 `[data-testid="dsha-dock-error"]` 与 `[data-testid="dsha-dock-error-close"]`，无队列且无错误时保持 `null` / `0px`）
- [i18n.ts](../../../packages/dsh-smart-assistant/src/client/chrome/i18n.ts)（抽离共享双语网络错误友好文案映射 `fmtErr`，供 `cabinet-panel.ts` 与 `ambient-dock.ts` 复用）
- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts)（新增 `.dsha-dock-pill.err` 样式）
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 为 `CabinetAmbientDock` 增加轻量的内联可关闭错误胶囊（并将网络异常本地化为可读提示），当 Dock 操作 reject 时直接在 Dock 区域即时反馈并支持一键 `×` 关闭，同时不破坏空闲态 `0px`（无操作且无错误时不占位）。
2. 补齐客户端单测验证 `inboxOp` / `resolveMemoryProposal` / `dismissDispatch` 失败时在 Dock 渲染可关闭错误提示。
3. 实机 CDP 断网点击「忽略」验证主对话界面清晰可见报错胶囊且可关闭，`pnpm check` 全绿。

## 验收证据

- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证 `inboxOp`、`resolveMemoryProposal`、`dismissDispatch` 失败均在 Dock 呈现 `role="alert"` 中文友好网络错误提示（不含 `Failed to fetch`），点击 `×` 消除并清零 `store.error`，全部清空后恢复 `null`（0px 空闲态）；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-090-093-cdp/report.json`）：断网点击 `[data-testid="dsha-dock-inbox-dismiss"]` 后 `bug091Pass: true`、`role: "alert"`、`hasCloseBtn: true`、`bug091Dismissed: true`；
- 全量门禁 `pnpm check` 全绿（15 测试文件 / 85 用例通过，17/17 门禁通过）。
