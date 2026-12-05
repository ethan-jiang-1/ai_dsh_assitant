---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-397：冷启动/新浏览器/刷新场景下首屏恢复竞态将用户丢进空白「分话题」Hero，且空白未绑定会话污染左栏列表

> 严重级别：P1（每次打开新浏览器或清缓存进入已有幕僚台，都停在空白 Hero 而非「私人主理人」主场，并制造幽灵「话 desk」分话题条目）｜发现：2026-12-05（实时 Chrome CDP 复现 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 在已有「私人主理人」历史对话与 9 件活跃事项的 dev 实例（`http://127.0.0.1:65476`）中，用全新浏览器配置（无既有 `localStorage`）打开首页或执行 `Page.reload()`，页面最终并未停在「私人主理人」主场，而是停在一个空白无历史会话 Hero 页：
  - 现场截图：`runtime/tmp/scratch/ux-audit/01-initial.png`、`runtime/tmp/scratch/ux-audit/p3-04-reader-after-reload.png`。
  - 实时 CDP 探针输出（`runtime/tmp/scratch/ux-audit/verify-bugs-396-399.mjs`）：`INIT: {"href":"http://127.0.0.1:65476/","title":"DSH 本地构建","surface":"lobby","heroVisible":true,"selectedItem":"话\ndesk","homeActive":false}`。
- 左侧 Action Board 的「分话题」区域同时出现无实际对话内容的空白会话 `话 desk` 并处于选中状态，用户必须再手工点一次「私人主理人」才能回到主场。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/index.ts`](../../../packages/dsh-smart-assistant/src/client/index.ts) 第 48 行在异步 `store.refresh()` 返回后才调用 `maybeFocusPrimaryOnDay0(ctx, store)`；但在此之前，原生 `UiWorkspaceService.restoreSelection()`（`vendor/dsh/packages/client/ui-workspace/src/client/navigation.ts` 第 443–472、221–236 行）在 `localStorage` 中无 `dsh.sessions.current` 时，会抢先连接工作区并在发现现有主理人会话已非 `blank` 后自动 `sessions.create()` 建出一条新的空白会话并挂载至 `mainView`。
- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 267–271 行中，`maybeFocusPrimaryOnDay0` 见到 `ctx.sidebarRight?.mounted?.getSnapshot() !== undefined` 即直接 `return`，无法区分「用户主动打开了某会话」与「DSH 启动恢复自动塞进来的未绑定空白会话」，于是放弃跳转主理人。
- 同时 [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts) 第 344–353 行收集 `primaryTopicSessionIds` 时未过滤 `item.blank === true`，导致这条空壳会话直接暴露在左栏「分话题」列表中。此外 `index.ts:48` 返回空清理函数 `() => {}`，HMR/卸载时未取消挂起的回调与 450ms 重试定时器。

## 复现
1. 准备一个「私人主理人」已有至少 1 轮历史对话的实例（`pnpm start`）。
2. 在无痕窗口打开该实例 URL（或清除 `localStorage` 中的 `dsh.sessions.current` 后刷新页面）。
3. 等待首屏加载完成：页面停留在空白 `私人主理人 · 分话题` Hero（标题 `DSH 本地构建`），左栏选中空白项 `话 desk`，并未进入「私人主理人」主线。

## 修复方案（候选，未选定）
- 方案 A（启动自愈跳转 + 过滤空白未绑定分话题）：在 `maybeFocusPrimaryOnDay0` 中，若当前未发生用户手动导航且 `mounted` 为 `undefined` 或指向一条未绑定席位/事项的 `blank === true` 会话，则切回 `primary.currentSessionId`（并在 `index.ts:48` 加 `disposed` 守卫清理定时器）；同时在 `cabinet-routes.ts:348` 过滤 `item.blank === true` 不列入 `primaryTopicSessionIds`。代价：需确保用户主动点进某个有内容的分话题时不被误拉回主场（仅对 `blank === true` 且无用户点击事件触发）。
- 方案 B（宿主启动/首拉时清理或复用空闲空白会话）：除方案 A 的前端跳转外，由客户端/宿主不对未发消息的自动空白会话落入左栏分组，仅在用户真正发出首条消息（`blank === false`）后才显示为「分话题」。代价：与方案 A 互补，需确认新建分话题草稿态在用户显式需求下不被意外隐藏。

## 修好定义

- maybeFocusPrimaryOnDay0 识别未绑定或空白会话主动聚焦主理人，并在左栏看板与 /api/cabinet.state 过滤未绑定或空白分话题，仅在真实消息落地后纳入 primaryTopicSessionIds。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 1 · Wave 1）
- 关联验证套件：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)、[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
