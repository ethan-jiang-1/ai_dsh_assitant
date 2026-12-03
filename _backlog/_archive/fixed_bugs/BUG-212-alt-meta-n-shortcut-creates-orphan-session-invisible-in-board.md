---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-212：快捷键 `Alt+Meta+N`（`⌥⌘N`）绕过 CSS 隐藏的「新建会话」按钮，创建左侧看板不可见的孤儿会话

> 严重级别：P1（违背「单入口不迷路」核心 UX 契约，误触快捷键即产出无处寻回的孤儿会话）｜发现：2026-12-04（exploratory CDP 测试）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `SlotTestRuntime` HMR 卸载清理 + 实机 Chrome `Input.dispatchKeyEvent` 验证｜去向：none
> 可关闭：是

## 现象与现场证据

1. DOM 探针确认左栏原生新建会话按钮 `button[class*="newSession"]` 虽然被设为 `display: none`，但仍挂载在 DOM 中并保留 `aria-keyshortcuts="Alt+Meta+N"`。
2. 在隔离克隆实例（已关闭预览弹窗、停留在「私人主理人」主场）通过 CDP `Input.dispatchKeyEvent` 真实触发 `Alt+Meta+N`（`modifiers: 5`, `KeyN`）：
   - 主区立刻切换至一个全新的空白会话（Hero 显示 `私人主理人 · 分话题 · 共享你的偏好与幕僚团`）；
   - `document.documentElement.dataset.dshaSurface` 变为 `null`，左栏 `私人主理人` 失焦（`className: "dsha-home-anchor"`），行动看板中没有任何条目处于选中态，也没有任何列表项指向这条新会话；
   - 一旦用户切回「私人主理人」或任意专项，这条孤儿会话便彻底从左栏消失，再也无法找回。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/chrome/theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 第 32 行仅通过 CSS `button[class*="newSession"]{display:none!important;}` 在视觉上隐藏了「新建会话」按钮，并未拦截或禁用 DSH 原生注册的 `Alt+Meta+N` 快捷键命令；
- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 的行动看板只渲染 `私人主理人` 锚点与 `state.matters`，不展示无归属的分话题/自由新建会话。

## 复现

1. 启动 Web 界面，确保停留在「私人主理人」主场且无弹窗遮挡。
2. 在键盘上按下 `⌥⌘N`（`Alt+Meta+N`）。
3. 观察主区跳入空白「分话题」会话且左栏无任何条目对应它；点击「私人主理人」返回后，无法再从左栏找到刚才的会话。

## 修好定义

1. 在客户端 `ctx.effect` 生命周期内注册 `window` capture 阶段 `keydown` 监听，拦截 `session.new` 快捷键（`Alt+Meta+N` / `Alt+Ctrl+N` 及桌面端对应主修饰键），阻止 DSH 原生创建孤儿会话，改为切回私人主理人主场并聚焦输入框（附轻 Toast 提示）；
2. HMR/插件 `dispose` 时必须彻底注销该监听（Rung 3 HMR-safety 单测见过红并转绿）；
3. 实机 CDP 验证触发 `Alt+Meta+N` 后不产生空白会话、左栏保持主场选中。

## 验收证据

- [brand-and-home.ts](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts)：在 `ctx.effect` 内挂载 `window` capture `keydown` 拦截 `session.new`（`Alt+Meta+N` / `Alt+Ctrl+N` 及桌面端主修饰键）并在 dispose 时移除；
- [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)（Rung 3 HMR-safety）+ 实机 CDP 验证：`homeActive: true` 且无孤儿会话生成。

## 修复方案（已选定）

- **方案 A（客户端捕获拦截 `Alt+Meta+N` 并导向主场输入框）**：在插件客户端生命周期内挂载 `window` capture 阶段 `keydown` 监听（按 DSH 快捷键绑定匹配），当用户按下新建会话快捷键时阻止默认触发，改为聚焦「私人主理人」主场输入框（并可选轻提示「直接在这里交代新事项即可」）。代价：需在卸载/HMR 时严格清理监听，且需确认 Windows/Linux 下对应修饰键组合。
- **方案 B（在行动看板保留「临时对话」瞬态入口）**：不拦截快捷键，但在检测到当前激活会话既非主入口也非专项/专席时，在左栏渲染一条瞬态入口或自动将其归并回主入口。代价：仍会制造空白会话，与「消灭杂散新会话」的设计初衷背道而驰。
