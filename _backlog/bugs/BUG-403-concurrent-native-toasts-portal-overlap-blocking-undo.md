---
status: 排查中
severity: P1
opened: 2026-12-05
---

# BUG-403：并发触发多条原生 Toast 时全部 Portal 重叠在同一坐标（`top: 40px; left: 50%`），遮挡报错并阻塞「撤销」操作

> 严重级别：P1（连续编辑/操作触发的报错提示与「撤销」按钮互相重叠压盖，导致错误不可读或「撤销」按钮点不到）｜发现：2026-12-05（读码交叉核对 `vendor/dsh` 确认）｜状态：排查中

## 现象与现场证据
- 在「记忆与成果」执行可撤销操作（如快速记住/行内修改，弹出带「撤销」按钮的 Toast）后 3 秒内触发第二条操作或校验警告（如连续切换流程规则、连点操作或异步失败提示），两条原生 Toast 会完全叠压在屏幕顶部正中同一像素坐标，文字与阴影重影，且下层 Toast 的「撤销」按钮或错误提示被完全遮挡、无法点击。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/chrome/primitives.ts`](../../packages/dsh-smart-assistant/src/client/chrome/primitives.ts) 第 109–134 行将最多 4 条 `ToastMsg` 保留在 `toastQueue` 中，当 `list.length > 1` 时渲染 `<div data-testid="dsha-toast-stack">...list.map(renderItem)</div>`，误以为外层 `<div>` 会把原生 `<Toast>` 纵向堆叠。
- 实际上原生 [`vendor/dsh/packages/client/ui-primitives/src/Toast.tsx`](../../vendor/dsh/packages/client/ui-primitives/src/Toast.tsx) 第 75–100 行与 `Toast.module.css` 第 6–34 行对每个实例无条件执行 `createPortal(<div className={css.toast}>...</div>, document.body)`，且 `.toast` 固定定位在 `position: fixed; top: 40px; left: 50%; z-index: 1100; transform: translateX(-50%)`——导致所有并发原生 `<Toast>` 全部叠在同一坐标。

## 复现
1. 在正常加载 `@deepseek-ai/dsh-client-ui-primitives` 的 Web 实例中打开「记忆与成果」。
2. 快速添加或修改一条记忆（弹出含「撤销」按钮的绿色 Toast）。
3. 在 3 秒内立即再触发另一条 Toast（例如提交一条空行内编辑触发警告 Toast，或修改另一条记忆）。
4. 观察视口顶部中央（`top: 40px; left: 50%`）：两条 `<div role="alert">` 完全重叠，无法清晰阅读且前一条的「撤销」操作被压盖无法点击。

## 修复方案（候选，未选定）
- 方案 A（原生模式串行队列：同一时刻仅渲染队首 1 条，`onDone` 后推进）：在 `native === true` 时只渲染 `list[0]`，队列内仅允许高优（`warning` 或带 `actions` 的可撤销提示）排队，普通无动作成功提示可直接合并替换。代价：100% 贴合上游原生单槽 `<Toast>` 契约，零 CSS hack；连续快速操作时展示节奏略串行。
- 方案 B（原生模式保留单条最新 + 保护含 `actions`/`warning` 提示）：普通 Toast 直接替换当前展示，若当前展示含 `Undo` 动作或告警则待其退出或提供快捷关闭后再切下一条；非原生 fallback 继续保留纵向堆叠容器。代价：反馈更及时、绝无重叠，状态机略多 5 行优先级判断。
