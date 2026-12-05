---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-408：「我的幕僚」新增/编辑席位表单中的「选目录」Web 回退路径在页面底部错位展开，点选目录反倒篡改「工作台搬家」路径

> 严重级别：P1（在 Web 端为专席配置显式授权目录时表单内毫无反馈，回退目录浏览器错挂在页面底部的「高级设置」里，且点选任何目录都会默默改写高危的「工作台搬家」目标路径而非席位授权目录）｜发现：2026-12-05（读码确认 + 实机点击验证）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 在「我的幕僚 → + 新增专席」（或「编辑席位」）表单的「显式授权业务目录」一行点击「选目录」（`Pick`）：
  1. 实机 Chrome Web 端（`runtime/tmp/scratch/ux-audit/verify-bugs-396-399.mjs`）点击「选目录」后，席位表单区域既无弹窗也无内联列表，用户看不到任何反馈。
  2. 当 `ctx.uiWorkspace.pickDirectory` 不可用或被取消而落入 `browseDir()` 时，目录浏览器（`data-testid="dsha-dir-browser"`）**仅渲染在页面最底部 `<details data-testid="dsha-desk-advanced">`（高级设置/工作台搬家）折叠区中**，远离顶部的席位表单。
  3. 更严重的是，点击该目录浏览器中的任意子目录按钮时，回调写死了 `setDeskInput(e.path)`——静默改写了高危的「工作台搬家路径」输入框，而席位表单的「显式授权业务目录」输入框（`newDirPath`）依然为空。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 74–75 行：`pickDir(onPicked)` 在降级调用 `browseDir()` 时**完全丢弃了 `onPicked` 回调**，直接用全局唯一的 `deskInput` 作为初始路径并写入单一的 `browse` 状态。
- 同文件第 210 行席位表单传给 `pickDir` 的是 `p => setNewDirPath(p)`，但在第 213、223 行中，`browse !== undefined` 仅挂载在 `dsha-desk-advanced` 折叠区下，且所有子目录按钮写死执行 `setDeskInput(e.path)`，与席位表单完全脱钩。

## 复现
1. 在 Web 浏览器打开「我的幕僚」，点击 `+ 新增专席`（或任意席位 `⋯ → 编辑席位`）。
2. 在「显式授权业务目录」行点击 `选目录`（在无原生系统文件弹窗的 Web 环境或取消原生弹窗时触发 `browseDir()`）。
3. 观察席位表单内无目录选择器出现；滚到页面最底部的「高级设置、原始档案与安全审计」看到展开的目录列表，点击任意子目录后，顶部「显式授权业务目录」仍为空，而被改写的是底部「切换并搬家」对应的 `dsha-desk-input`。

## 修复方案（候选，未选定）
- 方案 A（记录 `browseTarget: 'desk' | 'seat-dir'` 并在对应区域就地渲染）：给 `browse` 状态附带目标归属，当目标为 `'seat-dir'` 时直接在席位表单内联渲染目录浏览器并调用 `setNewDirPath(e.path)`，仅当目标为 `'desk'` 时在高级设置区渲染并调用 `setDeskInput(e.path)`。代价：改动小、零依赖、彻底消除跨区串写风险。
- 方案 B（抽出通用 `DirectoryBrowserModal` 目录选择弹窗）：`pickDir(onPicked)` 在降级时打开统一模态弹窗，支持上下级导航与「选择当前目录」确认并回传 `onPicked(path)`（同时顺带解决当前 `.slice(0, 8)` 静默截断问题）。代价：交互体验更完整，但需新增弹窗组件代码。

## 修好定义

- cabinet-panel 为 dir browser 显式区分 target: "desk" | "seat-dir"，席位表单「选目录」就地渲染目录浏览器并回填 newDirPath，不再修改工作台搬家路径。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 5 · Wave 5）
- 关联验证套件：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
