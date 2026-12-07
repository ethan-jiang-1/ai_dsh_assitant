---
status: 排查中
severity: P1
opened: 2026-12-07
---

# BUG-484：`/routine` 斜杠指令泄露中英混杂文案、英文模式硬编码回复中文，且越界暴露于隔离专席与临时对话

> 严重级别：P1（会话隔离越界 + 语言纯度违约：`/routine` 装饰将 `available` 硬编码为 `() => true`，令离线财务 1v1 专席与独立临时对话均可唤起并执行任意工作台流程、甚至把用户切离当前隔离会话；同时中/英文 `/` 菜单均混显中英双语描述，且直接执行 `/routine` 在英文模式下返回硬编码中文）｜发现：2026-12-07（第三轮实机 Chrome CDP `probe1` / `probe4` / `probe7`）｜状态：排查中

## 现象与现场证据

- 实机 Chrome CDP（`probe4-real-en-dark-proxy-menus.mjs` Section 1）在英文（`en`）界面于输入框键入 `/`：
  - 菜单项为 `"routine查看或一键触发常规流程 / List or run standing routines"`（中文泄露进英文 UI；中文界面下同样泄露英文后缀）。
- 实机 Chrome CDP（`probe7-ephemeral-and-edges.mjs` Section 3）在离线内密专席「财务与数据官」1v1 对话键入 `/`：
  - `/ask` 正确隐藏，但 `/routine` 仍暴露在菜单中，允许从离线专席触发外联/主理人工作台例程并跳转离开。
- 读码 [`packages/dsh-smart-assistant/src/roster.ts`](../../packages/dsh-smart-assistant/src/roster.ts) 第 37、43–56 行：命令 `description` 硬拼双语，命令处理器返回全部硬编码中文字符串。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/composer-controls.ts`](../../packages/dsh-smart-assistant/src/client/composer-controls.ts) 第 216–218 行：`cmd.decorate({ name: 'routine', available: () => true, ... })` 未像第 196 行 `/ask` 一样按 `isPrimarySurfaceSession(store.getSnapshot(), s.sessionId)` 限定作用域，也未传入随 `currentProductLang()` 动态切换的 `label` / `description`。
- [`packages/dsh-smart-assistant/src/roster.ts`](../../packages/dsh-smart-assistant/src/roster.ts) 第 37–57 行使用硬编码双语/纯中文描述与输出。

## 复现

1. 切换语言至 English，在主理人输入框键入 `/` → 观察 `/routine` 项泄露中文 `"查看或一键触发常规流程"`。
2. 进入「我的幕僚 → 财务与数据官 → 1v1 直连」或临时对话，在输入框键入 `/` → 观察 `/routine` 越界可见并可触发其他席位例程。

## 修复方案（候选，未选定）

- 方案 A（推荐）：
  1. 在 `composer-controls.ts` 为 `/routine` 装饰补齐 `label: () => tr('常规流程', 'Routines')`、`description: () => tr('查看或一键试跑常驻流程规则', 'List or run standing routines')`，并将 `available` 收紧为 `s => isPrimarySurfaceSession(store.getSnapshot(), s.sessionId)`（与 `/ask` 一致，仅在主理人客厅/专事/分话题可用）；
  2. 在 `src/roster.ts` 将宿主兜底 `description` 改为纯英文模型/CLI 可读描述（浏览器由 `commandUi.decorate` 接管双语展示），并统一精简直接执行回执。
  - 代价：零新增依赖，彻底对齐 `/ask` 与语言纯度契约。
- 方案 B：仅改 `src/roster.ts` 描述字符串。
  - 代价：单语言模式下仍无法按实时 `ctx.locale` 动态切换，且离线专席与临时对话的越界暴露未修。
