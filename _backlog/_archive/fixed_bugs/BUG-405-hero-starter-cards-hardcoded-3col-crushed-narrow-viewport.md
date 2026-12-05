---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-405：开屏起手卡 `.dsha-hero-cards` 写死 3 列无响应式折行，窄屏或展开右栏时卡片被挤成 ~90px 竖条

> 严重级别：P1（1024–1280px 展开右栏或窄窗访问主理人/专席空白引导页时，3 张起手卡被压成极窄多行竖条并把核心输入框挤出首屏）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 进入空白「私人主理人」或任意按需唤醒专席的 1v1 引导 Hero 页，在 1024px–1280px 窗口打开右侧边栏（或缩窄窗口使中央列接近 `CENTER_MIN = 400px`）时，3 张起手引导卡依然强行挤在同一行 3 等分。
- 扣除 `.heroWorkspaceRow` 左右内边距（36px）、两道 8px 栅格间距（16px）及每卡左右 padding（26px），在 400px 中央列下每张卡片正文宽度仅剩 **约 90px**，标题与说明折成 6–8 行竖排文字，同时大幅撑高 Hero 区域把下方核心输入框顶向/顶出视口底部。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 875–880 行：
  ```css
  .dsha-hero-cards {
    display:grid;
    grid-template-columns:repeat(3,minmax(0,1fr));
    gap:8px;
    width:100%;
  }
  ```
- 与同文件已做自适应处理的 `.dsha-cab-grid`（`repeat(auto-fill, minmax(min(300px, 100%), 1fr))`）和 `.dsha-file-grid`（含 `@media` + `@container` 断点）不同，`.dsha-hero-cards` 硬编码了 3 列且全文件没有任何 `@container` / `@media` 折行规则。

## 复现
1. 打开任一空白主理人或空白专席（如「机要秘书」1v1 直连）的 Hero 引导页。
2. 将浏览器窗口调至 1024px–1280px 并展开右侧边栏（或将窗口缩窄至 ~760px）。
3. 观察 3 张起手卡片：仍然 3 列硬挤，文案严重竖向折行挤压页面高度，输入框被推低。

## 修复方案（候选，未选定）
- 方案 A（原生自适应栅格）：将 `.dsha-hero-cards` 改为 `grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr))`。代价：改动 1 行 CSS，无需新增容器查询；中等宽度下会出现 2+1 排布。
- 方案 B（容器查询 3 列 → 1 列紧凑堆叠）：给 `.dsha-hero-wrap` 声明 `container-type: inline-size`，在 `@container (max-width: 540px)` 下改为单列紧凑横向排版（必要时收起次要长描述）。代价：避免 2+1 孤卡且控制整体高度不把输入框挤出首屏，需多写约 10 行 CSS。

## 修好定义

- .dsha-hero-cards 使用 repeat(auto-fit, minmax(min(176px, 100%), 1fr)) 响应式栅格，窄中栏自动折行且不出现 ~90px 挤压竖条。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 5 · Wave 5）
- 关联验证套件：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
