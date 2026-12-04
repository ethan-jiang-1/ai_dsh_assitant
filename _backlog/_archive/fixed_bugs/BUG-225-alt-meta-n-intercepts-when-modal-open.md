---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-225：`Alt+Cmd+N` 拦截在弹窗打开时仍强制切回主场，留下悬空错位弹窗

> 严重级别：P2（在重命名会话、确认放弃修改、风险确认或设置弹窗打开时按 `Alt+Cmd+N`，后台会话被悄悄切走而旧弹窗仍悬空盖在错误页面上）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore2.mjs`）：
   - 进入某专项会话，按 `Alt+Cmd+G` 打开原生「重命名会话」弹窗（`modalOpenBefore: true`）；
   - 保持弹窗开启状态按下 `Alt+Cmd+N`；
   - 实测结果：`{"modalOpenBefore":true,"modalStillOpenAfter":true,"switchedToHomeToast":true,"surfaceAfter":null}`——界面底层已从专项切回「私人主理人」并弹出绿色 Toast「直接在此交代新事项即可」，而针对原专项的重命名弹窗仍然停留在屏幕上。
2. 对比上游 [`ui-workspace/src/client/shortcuts.ts`](../../../vendor/dsh/packages/client/ui-workspace/src/client/shortcuts.ts#L78)：DSH 原生快捷键声明 `modals: []`，只要有任何 `[role="dialog"]` / `[aria-modal="true"]` 存在，框架自动抑制后台导航快捷键。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts#L84-L92) 在 `window` `keydown` capture 阶段无条件拦截 `KeyN` 组合键，未检查 `document.querySelector('[role="dialog"], [aria-modal="true"], dialog[open]') !== null`（也未通过 `ctx.shortcuts` 守卫），导致弹窗打开期间穿透触发后台导航与 Toast。
- 顺带可见同文件第 90 行 `tr('直接在此交代新事项即可', 'Start any new matter right here')` 也未随组件语言环境同步刷新或读取最新语言（依赖模块默认函数，若作为非 React 回调尚可但缺乏弹窗/输入框脏态保护）。

## 复现

1. 在任意专项会话按 `Alt+Cmd+G`（或点开任意设置/确认弹窗）。
2. 在弹窗保持打开的情况下按 `Alt+Cmd+N`。
3. 观察背景页面与弹窗：背景已被切回「私人主理人」并弹出成功 Toast，而原弹窗仍悬停在前景。

## 修复方案（候选，未选定）

- **方案 A**：在 `brand-and-home.ts` `onKeyDown` 开头增加 `if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [aria-modal="true"], dialog[open]') !== null) return`，弹窗打开时不拦截并交还弹窗焦点（代价：仅 ~2 LOC，彻底对齐 DSH `modals: []` 语义）。
- **方案 B**：优先尝试通过 DSH `shortcuts` 服务替换或包装 `session.new` 处理器，复用框架自身的 `regions` 与 `modals` 判定（代价：需验证是否允许覆盖官方已注册命令 ID，改动面较大）。

## 修好定义

- `brand-and-home.ts` 快捷键监听在存在 `[role="dialog"], [aria-modal="true"], dialog[open]` 时直接放行，不切回主场也不弹 Toast。
- 回归测试证明：存在 `role="dialog"` 弹窗时按 `Alt+Cmd+N` 不调用 `openSession` 且不弹 Toast；无弹窗时照常切回主场。

## 验收证据

- [brand-and-home.ts](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 与 [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：`KeyN` 在存在 `[role="dialog"], [aria-modal="true"], dialog[open]` 时直接放行不强切首页。
