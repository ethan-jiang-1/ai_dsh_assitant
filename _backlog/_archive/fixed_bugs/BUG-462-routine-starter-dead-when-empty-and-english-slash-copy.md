---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-462：零例程时点击第 3 张首屏起手卡「常规流程与定时」静默无反应，且 `/` 菜单中 `/routine` 暴露纯英文工程说明

> 严重级别：P1（首屏核心入口死点 + 中文界面斜杠菜单英文工程文案泄漏：用户删除全部例程或空例程启动时，点击首屏显眼的「常规流程与定时」起手卡毫无反应与提示；同时中文界面在输入框键入 `/` 时，`/routine` 行直接露出纯英文 `routine — List or trigger configured cabinet Routines (e.g. /routine or /routine morning-brief).`）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP 第二轮探索测试与截图实证）｜状态：已修 ｜ 审查：agent — 根因证据、单元回归、真实 Chrome 中文斜杠菜单与空例程起手卡复测、`pnpm check` 与 `pnpm check:ui` 全绿 ｜ 去向：none

## 现象与现场证据

- **现象 A（死点）**：清空全部流程规则（`routines.length === 0`）后回到空白「私人主理人」首屏，点击第 3 张起手卡「常规流程与定时」（`dsha-hero-starter-2`）：输入框维持空白、无弹窗、无 Toast、无页面跳转，完全静默无响应。
- **现象 B（文案泄漏）**：中文界面在输入框键入 `/`，斜杠命令弹窗第 3 行呈现 `routine — List or trigger configured cabinet Routines (e.g. /routine or /routine morning-brief).`，与相邻中文命令「模型 / 指定协作幕僚」严重割裂。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts) 第 216 行将 `/routine` 的 `commandUi.decorate` 门控为 `available: () => (store.getSnapshot().routines?.length ?? 0) > 0`。当 `routines` 为空时，装饰器被关闭；点击第 3 张起手卡提交 `/routine` 既不弹选择框也不给任何引导反馈。
- [`packages/dsh-smart-assistant/src/roster.ts`](../../../packages/dsh-smart-assistant/src/roster.ts) 第 37 行注册宿主 `/routine` 命令时硬编码了纯英文带示例参数的工程描述。

## 复现

1. 在中文界面输入框键入 `/` → 观察第 3 行为纯英文 `routine List or trigger configured cabinet Routines...`。
2. 打开左栏「规矩」，删除全部流程规则，回到空白「私人主理人」首屏。
3. 点击第 3 张起手卡「常规流程与定时」→ 页面与输入框无任何响应。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts) 将 `/routine` 装饰的 `available` 放宽为 `() => true`：当无已配置例程时，在弹窗中提供一条可点引导项「前往『流程规则』新建常规流程 / Open Flow rules to create a routine」，选中后直接打开 `CABINET_ROUTINES_PANEL_ID`。
- 在 [`packages/dsh-smart-assistant/src/roster.ts`](../../../packages/dsh-smart-assistant/src/roster.ts) 将 `/routine` 描述收敛为简洁中英双语说明 `查看或一键触发常规流程 / List or run standing routines`。

## 修好定义

1. `routines.length === 0` 时，点击第 3 张首屏起手卡「常规流程与定时」或输入 `/routine` 回车，均弹出清晰选择框并提供直达「流程规则」面板的可点项，不再静默死点。
2. 中文界面输入 `/` 时，`/routine` 展示可读中文说明，不再出现生硬英文命令示例。
3. 单元回归 + 真实 Chrome 实机复测全绿。

## 验收证据

- [`tests/client/cabinet-ui-slots.spec.ts`](../../../tests/client/cabinet-ui-slots.spec.ts) 新增 `BUG-462` 空例程 `commandUi.decorate('routine')` 回归：验证 `available() === true`、返回 `__manage__` 引导项并点选打开 `cabinet-routines` 面板（通过）。
- 实机 Chrome CDP 复测与截图目检：中文 `/` 菜单显示 `routine — 查看或一键触发常规流程 / List or run standing routines`；删除全部例程后点击第 3 张起手卡弹出「前往『流程规则』新建常规流程」，点击直达 `dsha-routines-panel`。
- `pnpm check`（517/517 单测、17/17 门禁零警告）与 `pnpm check:ui` 全绿。
