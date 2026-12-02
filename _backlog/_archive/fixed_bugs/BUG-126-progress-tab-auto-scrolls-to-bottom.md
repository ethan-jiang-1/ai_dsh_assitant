---
status: 已修
severity: P1
opened: 2026-12-01
---

# BUG-126：点开「进展与成果」页签时滚动容器自动贴底（`scrollTop = 2688px`），首屏直接藏掉「活跃专事总览」

> 严重级别：P1（核心导航交互级）｜发现：2026-12-01（端到端 CDP 实机点击与滚动盒实测）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
用户在客厅或任意专事窗口点击顶部 `进展与成果` 页签，期望第一眼看到最上面的「活跃专事总览」或「本专事状态 + 结案按钮」；但实际页面瞬间自动滚到 100% 最底部，首屏只露出一半交付卡片和空荡荡的「承诺待办与日程提醒」，把核心总览完全藏到视野之外。

## 现象与现场证据

1. 实机 CDP 点击客厅顶部 `进展与成果` 页签（`runtime/tmp/ux-e2e-walk/05-lobby-progress-tab.png` + `walk-pass2.mjs` step `23-lobby-progress-scroll`）：
   - 切过去未做任何滚动，实测 DOM 滚动容器 `div.dWSDQq_scrollBody` 立即处于 **`scrollTop: 2688, scrollHeight: 3369, clientHeight: 681`**（恰好 `3369 - 681 = 2688`，100% 贴底）；
   - 首屏完全看不到顶部的「活跃专事总览（7）」，用户以为「进展与成果」里只有最底部的「暂无待跟踪的承诺事项」。
2. 实机 CDP 点击专事 `运营团队大型活动策划` 的 `进展与成果`（`21b-matter-ops-progress.png` + step `21b-matter-ops-progress`）：
   - 实测 `div.dWSDQq_scrollBody` 同样处于 **`scrollTop: 188, scrollHeight: 869, clientHeight: 681`**（`869 - 681 = 188`，100% 贴底），顶部的专事标题与「✓ 结案沉淀并归档」按钮直接被卷出视野上方。

## 根因（读码确认）

1. DSH 原生会话视口把聊天流与 `conversation.view` 伴随页签装在同一类 `.scrollBody` 容器下，且对话页签带有默认贴底/保留 `scrollTop` 的行为；
2. [session-views.ts:25-60](../../packages/dsh-smart-assistant/src/client/session-views.ts#L25-L60)（`CabinetProgressView`）与 `CabinetMemoryView` 挂载时没有把自身包裹在独立的 `height: 100%; overflow-y: auto` 滚动容器中，也没有在 `useEffect` 里将最近可滚动祖先（或自身根元素）的 `scrollTop` 重置为 `0`。

## 复现

1. 启动 `pnpm start` 并打开有数条对话历史的客厅（或任意已有交接轨的专事会话）；
2. 点击会话顶栏 `进展与成果` 页签；
3. 观察滚动条位置与首屏内容：页面直接停在最底部，必须手动向上滚 2000+ px 才能看到「活跃专事总览」。

## 修复方案（选定）

- **方案 A（选定）**（伴随视图自带顶对齐滚动盒 + 挂载回顶）：在 `CabinetProgressView` / `CabinetMemoryView` 的根元素上通过 `ref` 在挂载与 `sessionId` 切换时寻找最近可滚父容器并重置 `scrollTop = 0`（同时用 `requestAnimationFrame` 覆盖宿主首帧贴底）。代价：需避免干扰用户在视图内的手动滚动（仅在初次挂载与 `sessionId` 变更时触发一次）。
- **方案 B（未选，理由见下）**（在 `.dsha-view-wrap` 外层接管独立滚动容器）：让伴随视图占满可视高度自行 `overflow-y: auto`，脱离宿主 `.scrollBody` 的滚动位置继承。代价：需核实 DSH 原生 `conversation.view` 外层 flex 高度约束在 Light/Dark 与窄分栏下不会出现双滚动条。

## 修好定义

1. 从客厅或专事点击 `进展与成果` / `TA 记得的` 页签，首帧滚动位置为 `scrollTop === 0`（顶部总览/专事标题可见）。
2. 切换会话（`sessionId` 变化）后同样回到顶部；用户在当前视图内手动滚动后，普通重渲染不把位置拉回。
3. 不引入第二个纵向滚动条：伴随视图仍由宿主滚动容器承载，只做一次性复位。
4. 测试：`tests/client/` 挂载视图到带可滚动祖先的 DOM，断言挂载与 `sessionId` 变更时祖先 `scrollTop` 归零、无关重渲染时保持原值。

## 验收证据

- 代码：`session-views.ts` 新增 `useCompanionTopAnchor`，挂载与会话切换时把最近可滚动祖先归零，并在下一动画帧补一次；普通重渲染不再写 `scrollTop`。
- 单测：`tests/client/companion-and-provenance.spec.ts` 用可观测 `scrollTop` 的滚动祖先断言「挂载归零 → 用户滚到 900 后重渲染保持 900 → 切会话再归零」。
- 实机：`pnpm walk`（`1200x760`，报告 `runtime/tmp/ux-walk/run-s2c/report.json`）客厅 `进展与成果` `scrollTop 0`（可滚 2908）、专事页签 `scrollTop 0`（可滚 475），均从修前 `2908/2908` 与 `375/375` 转绿。
