---
status: 排查中
severity: P1
opened: 2026-12-05
---

# BUG-395：点击左上角「私人幕僚台」品牌按钮空白区绕过回主场拦截，误建空白分话题会话

> 严重级别：P1（核心导航「点击品牌回主场」契约失效，误造空白会话并偏离主理人主线）｜发现：2026-12-05（实时 Chrome CDP 探索 + 读码确认）｜状态：排查中

## 现象与现场证据
- 在实机 dev 实例（`http://127.0.0.1:65476`，1440×900，先进入事项「太太的 BBQ Party」）中，点击左上角品牌按钮 `button.C0CMAG_brand.C0CMAG_wide`（实测按钮宽度 `216×24px`，文字「私人幕僚台」+ 图标仅占左侧约 `100px`，右侧超过 `115px` 均属按钮可点区域；同时按钮自身 `aria-label` 仍为 `"新建会话"`）。
- 点击后页面并未回到「私人主理人」主对话，而是跳进全新的空白分话题 Hero 页（`document.title` 变为 `"DSH 本地构建"`，无会话历史，正文出现 `私人主理人 · 分话题 · 共享你的偏好与幕僚团` 与空输入框），直接违背 [`docs/contracts/product.md`](../../docs/contracts/product.md) 中「Brand 点击安全回主场」的产品契约。
- 现场取证：`runtime/tmp/scratch/ux-audit/p2-03-after-brand-click.png` 与 `runtime/tmp/scratch/ux-audit/report-phase2.json`（`brandClick.brandClickRes = { ok: true, aria: "新建会话", cls: "C0CMAG_brand C0CMAG_wide" }` → `after = { surface: "lobby", title: "DSH 本地构建", activeHeader: "" }`）。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 第 23–38 行中，`useBrandAnchor` 仅在注入槽位的内层 `<span>`（`dsha-brand-hit` 与 `dsha-brand-name`）上绑定了 React `onClick`，并未在宿主 `<button>`（`ref.current.closest('button')`）上注册捕获期 `click` 监听（第 26–30 行仅在 `btn` 上绑定了 `keydown`，漏绑了 `click`）。
- 原生 `ui-sidebar` 将整条 `216px` 宽的 `<button class="C0CMAG_brand C0CMAG_wide" aria-label="新建会话">` 绑定了 `openNewSession()`。因此用户只要点中品牌图标与文字之间的间隙、文字右侧的按钮空白热区，或通过无障碍/自动化触发按钮本身的 `click`，事件都不会经过内层 `<span>`，直接触发原生 `openNewSession()` 制造空白分话题会话。
- 此外，外层按钮的 `aria-label="新建会话"` 也未被覆盖或同步语义，读屏用户按 Tab 聚焦该按钮时仍会听到「新建会话」而非「回到私人主理人」。

## 复现
1. 启动 `pnpm start` 并在浏览器打开 dev 实例，从左侧看板任选一条事项（如「太太的 BBQ Party」）。
2. 在左上角品牌栏「私人幕僚台」文字右侧的空白区域（同一 `<button>` 热区内、收起侧边栏图标左侧）单击鼠标左键（或在 DevTools 执行 `document.querySelector('button[class*="brand"]').click()`）。
3. 观察主画布：未回到「私人主理人」历史主线，而是新建并进入一个空白 `私人主理人 · 分话题` Hero 页面。

## 修复方案（候选，未选定）
- 方案 A：在 `useBrandAnchor` 的 `useEffect` 中对 `btn = ref.current?.closest('button')` 同步注册捕获期 `click` 监听（`btn.addEventListener('click', onClick, true)`），非折叠轨 `.railMark` 时调用 `e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.(); openPrimaryAssistant(ctx, store)`，并同步修正 `btn` 的可访问标签/提示（或在卸载时恢复）。代价：需避免 mark 与 name 两个实例在同一 `<button>` 上重复挂载两次 `click` 监听（可按 `btn` 去重或仅在 `mark` 挂一次），并注意放行折叠轨 `.railMark` 展开侧栏。
- 方案 B：通过样式让内层 `dsha-brand-hit` / `dsha-brand-name` 铺满父 `<button>` 全部热区并消除间隙，同时保留方案 A 的无障碍标签处理。代价：仍无法拦截直接派发到 `<button>` 的无障碍/程序化 `click()`，且对上游 `ui-sidebar` 按钮内部 flex 布局较脆弱。
