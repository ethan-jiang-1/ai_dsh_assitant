---
status: 已修
severity: P1
opened: 2026-12-16
---

# BUG-666：DSH 0.3.0 新增的 `ui-session-panel` 未纳入产品 curtain，默认停靠进主聊天驾驶舱

> 严重级别：P1（升级引入的新默认 UI 直接出现在非技术 principal 的「calm cockpit」，产品合同未覆盖）｜发现：2026-12-16（活体 CDP 探针 + dev 组合 dump + vendor 读码）｜状态：已修（修复结论：executive-shell.patch.yml 禁用 `ui-session-panel`；dump 确认 disabled，live DOM 无 "Session panel"/Subagents 入口；冻结旅程与 verify:fast 绿）｜审查：agent — diff 复核通过（禁用行归属 executive-shell 隐藏清单；台账/atlas 同步）｜去向：none

## 现象与现场证据

- 活体：`pnpm start`（dev 实例 `http://127.0.0.1:59797`）+ CDP 探针（`runtime/tmp/scratch/explore-030/probe-leaks.ts`，1600×1000 视口）。页面 DOM 文本含 **"Session panel"**，且存在 `[aria-label*=panel]` 形态的 toggle（`report-leaks.json` → `sessionPanel.hasPanel: true, toggle: true`）；会话头附近可见 `Subagents / Background jobs / Session panel` 一组面板入口（`probe-sessionref.ts` → `headerText: "私人主理人SubagentsBackground jobsSession pan"`）。
- 组合证据：`pnpm dsh --profile dev --dump-config`（`runtime/tmp/dev-config.yml`）第 755 行 `- id: ui-session-panel` **无 `disabled`**（精确解析脚本逐行窗口验证，非截断误读）；同一 dump 里对照行 `ui-skill`/`ui-goal` 等被 `dsh-smart-assistant` patch 禁用的行均带 `disabled: true`，说明本行未被任何产品层处理。
- 读码证据：`vendor/dsh/packages/bundle/web-app/cordis.patch.yml:525-526` —— 0.3.0 在 web-app bundle **新增**该行（0.2.2→0.3.0 diff 确认为 added row）；`vendor/dsh/packages/client/ui-session-panel/src/client/visibility.ts:22` —— `if (fits) return visibility.pinned ? 'docked' : 'hidden'`；同文件 `:39-40` —— `pinned = createSnapshotStore<unknown>(true, { persist ... })` 默认 `true`，即桌面宽度足够时**默认停靠**。
- 产品合同冲突：[`packages/dsh-smart-assistant/patches/executive-shell.patch.yml`](../../packages/dsh-smart-assistant/patches/executive-shell.patch.yml) 的既有职责是"对非技术 principal 隐藏 developer/meta chrome"（21 行 UI 隐藏清单），本行是 0.3.0 新增的同类别 chrome，但清单未更新。

## 根因（读码确认）

0.3.0 上游把 Session 活动面板（Subagents / Background jobs / Session panel 三 tab）作为 web-app 默认组合新行发布，默认 `pinned=true` 自动停靠；本仓 bundle patch（`cabinet-core.patch.yml` / `executive-shell.patch.yml`）在升级适配时按 0.2.2 的行清单编写，未覆盖新增行 → 该面板以停靠形态进入产品默认界面。非崩溃、非数据错误，属「升级后用户可见面悄悄变化」的一类。

## 复现

1. `pnpm start`，打开交付的 URL（普通桌面窗口 ≥ 面板可停靠宽度）。
2. 进入任意会话的 Chat 视图，观察会话右侧/头部出现 "Session panel"（含 Subagents / Background jobs 入口）与面板 toggle。
3. `pnpm dsh --profile dev --dump-config | grep -A2 '^-\ id: ui-session-panel'` → 无 `disabled: true`，确认是组合默认而非本机残留状态。

## 修复方案（候选，未选定）

- 方案 A：`executive-shell.patch.yml` 追加 `- id: ui-session-panel / disabled: true`（代价：面板功能整体下线而非降级为默认收起；需同步更新 [`docs/contracts/product.md`](../../docs/contracts/product.md) 行清单与 prompt-snapshot 工具面无关、无快照影响）。
- 方案 B：若该行 Config 支持默认可见性键，则以 config 方式默认 `pinned=false`/hidden，保留 principal 手动展开能力（代价：需读 `ui-session-panel` 的 Config schema 确认键名存在；若只有浏览器 localStorage 持久（`dsh.sessionPanel.pinned`）则 config 路线不成立，退回方案 A）。
- 方案 C：仅 CSS/DOM 隐藏（代价：脆弱，随上游 DOM 变化即失效，违反本仓「不用 CSS 藏功能」惯例，不建议）。

## 修好定义

- 选定方案 A：`executive-shell.patch.yml` 新增 `ui-session-panel` 禁用；`docs/contracts/product.md` §三 台账新增对应行；`pnpm docs:atlas` 再生且 `docs:atlas:check` 绿。
- `pnpm dsh --profile dev --dump-config` 中该行带 `disabled: true`；live 页面 DOM 不再出现 "Session panel" 文本与 toggle；12 条冻结旅程与 `verify:fast` 保持绿。
