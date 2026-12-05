---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-410：右栏「溯源阅读」打开交付物后刷新页面（F5），阅读内容被清空为空占位提示

> 严重级别：P1（每次刷新浏览器或重启桌面端，用户正在核验的右栏交付物阅读状态全部丢失，留下一张失效空壳标签页）｜发现：2026-12-05（读码交叉核对 `vendor/dsh` 确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 用户从「记忆与成果 → 交付文档」或「我的幕僚 → 交付物」点开一份交付物，右栏展开「溯源阅读」并加载出核验结论与正文。
- 刷新页面（`Cmd+R` / `F5`）后，DSH 原生 `ui-sidebar-right` 按持久化布局重新打开了「溯源阅读」标签页，但标签正文全部丢失，变成空状态占位页 `dsha-reader-empty`（「请从「我的幕僚 → 交付物」中选择一份成果以展开核验。」）。
- 实机 Chrome 复现取证（`runtime/tmp/scratch/ux-audit/v410-reader-before-reload.png` → `v410-reader-after-reload.png`）：刷新前右栏完整渲染「研发部门改造与研发工具投资方案（首轮框架 + 落地路线）v1.0」的事实/假设/建议；执行 `Page.reload()` 并回到「私人主理人」后，右栏「溯源阅读」标签立刻退化为 `dsha-reader-empty`（「请从「我的幕僚 → 交付物」中选择一份成果以展开核验。」「打开我的幕僚」）。

## 根因（读码确认）
- [`vendor/dsh/packages/client/ui-sidebar-right/src/client/persistence.ts`](../../../vendor/dsh/packages/client/ui-sidebar-right/src/client/persistence.ts) 第 20 行与 `tab-domain.ts` 第 105 行仅持久化 `{ id, kind, contentId, title }`，恢复时所有标签的 `navigation.params` 均为 `undefined`（[`client-ui-contribution`](../../../.agents/skills/client-ui-contribution/SKILL.md) 亦明确提醒 *"navigation parameters are not layout state"*）。
- [`packages/dsh-smart-assistant/src/client/reader-tab.ts`](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts) 第 13–21、26、42、55–59 行将交付物定位参数（`dir`、`title`、`authorLabel`）仅通过易失的 `navigation.params` 传递，并缓存在进程内存 `Map`（`rememberedTargets`）中；`openTab(CABINET_READER_KIND, ...)` 写死了无参 `contentId`（`dsh-page://cabinetReader`），页面一刷新内存 Map 清空且 `params === undefined`，直接落入空态。

## 复现
1. 打开「记忆与成果 → 交付文档」，点击任一交付文档卡片在右栏打开「溯源阅读」。
2. 确认右栏已渲染出交付正文与核验区后，刷新页面（`Cmd+R` / `F5`）并回到该会话。
3. 观察右栏「溯源阅读」标签页：交付物内容消失，退化为「请从「我的幕僚 → 交付物」中选择一份成果以展开核验。」空页。

## 修复方案（候选，未选定）
- 方案 A（按 DSH 原生资源路由把目标编码进 `contentId`）：在 `sidebarRightTabs.register` 中注册 `patterns`（如 `dsh-resource://cabinet-deliverable/<encodedDir>?title=...&author=...`）并改用 `ctx.sidebarRight.openResource(...)` 打开，使 `ui-sidebar-right` 原生持久化 `contentId` 且支持同会话并排打开多份交付物对比。代价：需解析 `tab.contentId` 并补充 `canOpen` 声明。
- 方案 B（将 `rememberedTargets` 镜像持久化至 `localStorage` / `sessionStorage`）：按 `dsha.reader.v1.${targetKey}` 读写目标元信息，在关闭标签或读盘报 404 时清理。代价：改动极小，但同会话仍受限于单份阅读标签。

## 修好定义

- reader-tab 使用 dsh-resource://cabinet-deliverable/<dir> 编码 contentId 与 localStorage 冗余兜底，整页刷新（F5）后右栏溯源阅读器自动恢复原交付物内容。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 4 · Wave 4）
- 关联验证套件：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
