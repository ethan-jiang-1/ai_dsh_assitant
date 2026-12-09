---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-484：`/routine` 斜杠指令泄露中英混杂文案、英文模式硬编码回复中文，且越界暴露于隔离专席与临时对话

> 严重级别：P1（会话隔离越界 + 语言纯度违约：`/routine` 装饰将 `available` 硬编码为 `() => true`，令离线财务 1v1 专席与独立临时对话均可唤起并执行任意工作台流程、甚至把用户切离当前隔离会话；同时中/英文 `/` 菜单均混显中英双语描述，且直接执行 `/routine` 在英文模式下返回硬编码中文）｜发现：2026-12-07（第三轮实机 Chrome CDP `probe1` / `probe4` / `probe7`）｜状态：已修 ｜ 审查：agent — 机械门禁与实机 CDP 复测全绿 ｜ 去向：none

## 现象与现场证据

- 实机 Chrome CDP（`probe4-real-en-dark-proxy-menus.mjs` Section 1）在英文（`en`）界面于输入框键入 `/`：
  - 菜单项为 `"routine查看或一键触发常规流程 / List or run standing routines"`（中文泄露进英文 UI；中文界面下同样泄露英文后缀）。
- 实机 Chrome CDP（`probe7-ephemeral-and-edges.mjs` Section 3）在离线内密专席「财务与数据官」1v1 对话键入 `/`：
  - `/ask` 正确隐藏，但 `/routine` 仍暴露在菜单中，允许从离线专席触发外联/主理人工作台例程并跳转离开。
- 读码 [`packages/dsh-smart-assistant/src/roster.ts`](../../../packages/dsh-smart-assistant/src/roster.ts) 第 37、43–56 行：命令 `description` 硬拼双语，命令处理器返回全部硬编码中文字符串。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts) 第 216–218 行：`cmd.decorate({ name: 'routine', available: () => true, ... })` 未像第 196 行 `/ask` 一样按 `isPrimarySurfaceSession(store.getSnapshot(), s.sessionId)` 限定作用域，也未传入随 `currentProductLang()` 动态切换的 `label` / `description`。
- [`packages/dsh-smart-assistant/src/roster.ts`](../../../packages/dsh-smart-assistant/src/roster.ts) 第 37–57 行使用硬编码双语/纯中文描述与输出。

## 复现

1. 切换语言至 English，在主理人输入框键入 `/` → 观察 `/routine` 项泄露中文 `"查看或一键触发常规流程"`。
2. 进入「我的幕僚 → 财务与数据官 → 1v1 直连」或临时对话，在输入框键入 `/` → 观察 `/routine` 越界可见并可触发其他席位例程。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/roster.ts`](../../../packages/dsh-smart-assistant/src/roster.ts) 将 `/routine` 改为仅注册于主表面根会话（`agent.ctx.commands.register`，经 `agent/created` 与 `host.onSessionBindingChange` 动态同步并在 HMR 卸载完整撤回），说明与返回文案统一为纯英文；在 [`packages/dsh-smart-assistant/src/client/composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts) 将 `cmd.decorate` `available` 收紧至 `isPrimarySurfaceSession`。

## 修好定义

1. 财务 1v1（`cabinet-sealed`）、调研 1v1（`cabinet-external`）与临时对话不暴露 `/routine`。
2. 主理人会话可见 `/routine` 且说明为纯英文 `List or run standing routines`（零中英混杂），HMR 卸载后消失。

## 验收证据

- [`tests/host/cabinet-host-hmr-safety.spec.ts`](../../../tests/host/cabinet-host-hmr-safety.spec.ts) 与 [`tests/client/ux-invariants-contracts.spec.ts`](../../../tests/client/ux-invariants-contracts.spec.ts)：验证宿主按代理隔离、纯英文描述、HMR 撤回及客户端 `available` 隔离。
- 实机 Chrome CDP 复测：主理人 `/` 显示 `routine · List or run standing routines`，财务 1v1 `/` 零 `/routine`。
- `pnpm check`（544/544 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
