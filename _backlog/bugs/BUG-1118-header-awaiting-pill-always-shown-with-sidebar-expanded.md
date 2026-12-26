---
status: 排查中
severity: P1
opened: 2026-12-27
source: e2e
classes: [M11, M8]
---

# BUG-1118：左栏展开时主页顶栏仍常驻「等你拍板」胶囊，违反单点提醒契约

> 严重级别：P1｜发现：2026-12-27（e2e）｜状态：排查中

## 抓法
- 2026-12-27，真浏览器 E2E：在隔离 run home 把 Q4预算复盘 置为 `pending_confirm` + 2 个 reply-source `pendingItems`，起服务开 1600×1000 页面（左栏展开，`[data-sidebar-collapsed]` 不存在）。读 `[data-testid="dsha-header-collapsed-alert"]` 的文本、可见性与 `getClientRects()`。
- 合同：`docs/contracts/product.md` P1「单点提醒降噪（左栏为唯一常驻总看板，主页顶栏仅在左栏折叠时补显待拍板胶囊…）」；静态：`sidebar-slots.tsx:889` 无条件 `collapsedPill(...)`、`conversation.module.css:589` 只设 `display:inline-flex`，无折叠门。

## 最早可拦截层
- 层：client happy-dom / 组件级：以「主理人主页 + 有 awaiting matter + 左栏未折叠」挂 header utility，断言 `dsha-header-collapsed-alert` 不应渲染（或 CSS display none）。也可直接补 walk 的「主页顶栏无重复提醒」断言。

## 现象与现场证据
- 实测返回：`pill:"1 件等你拍板 待拍板"`, `collapsed:false`, `visible:true`；DOM body 同时有左栏「手头的事 1 / 等你拍板 · 1 / Q4预算复盘 / 2 项待定」与顶栏「1 件等你拍板」。
- 即：左栏展开（唯一常驻总看板已显示）时，顶栏仍常驻重复的待拍板胶囊——违反 P1「单点提醒降噪」的原文。
- `sidebar-slots.tsx:889` 在 `isPrimaryMain` 的 return 里无条件调用 `collapsedPill(awaitingTotals.matters, topWaitingMatter)`；CSS `.collapsedAlert` 无 `[data-sidebar-collapsed]` 等条件门。

## 根因（读码确认 / 假设）
`collapsedPill` 在 isPrimaryMain 分支没有被「左栏已折叠」条件包住（注释/合同要求它只在该条件下显示）；CSS 也没有把非折叠态隐藏。

## 复现
1. 造一个 awaiting matter（pending_confirm + pendingItems，如 2 项待定）并停在主理人主页。
2. 保持左栏展开（点一下收起按钮会折叠；当前不折叠）。
3. 看顶栏：出现「1 件等你拍板 待拍板」胶囊（`dsha-header-collapsed-alert`）；左栏「手头的事」同时显示「等你拍板 · 1」。
4. 期望：左栏展开时顶栏不显示该胶囊（只是补显）。

## 修复方案（候选，未选定）
- 方案 A：在 sidebar-slots 判左栏折叠状态（如读 `[data-sidebar-collapsed]`/props.collapsed），只有 collapsed 才渲染 collapsedPill。
- 方案 B：CSS：`.collapsedAlert{display:none}` + 在 `[data-sidebar-collapsed]` 内才 `display:inline-flex`。
- 需补一条 UX 不变量 spec 防重复提醒。
