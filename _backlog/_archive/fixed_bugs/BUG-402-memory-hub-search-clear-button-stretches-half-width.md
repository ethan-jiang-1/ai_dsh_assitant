---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-402：「记忆与成果」搜索框输入字符后，`.dsha-search-box > *` 将清除按钮（×）拉伸占满一半宽度

> 严重级别：P1（用户输入任意搜索词即破坏搜索框可用性：输入区骤缩一半，右侧半个框体变成误触清空热区）｜发现：2026-12-05（读码确认 + CSS 规则核实）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 在「记忆与成果」页面点击搜索框（`搜索记忆、待办或交付…`）并输入任意字符后，条件渲染的清除按钮 `×` 挂载为 `.dsha-search-box` 的第二个直接子元素。
- 由于 CSS 通配子选择器 `.dsha-search-box > *` 赋予所有直接子元素 `flex: 1; min-width: 0; padding: 0 !important; height: 100% !important`，清除按钮被强行拉伸占据搜索框的 **50% 宽度**，且与浏览器原生 `input[type="search"]` 的清除 `×` 并排形成「双叉」错乱布局，用户在搜索框右半区点击试图定位光标时会意外触发清空搜索。
- 实机 Chrome 复现取证（`runtime/tmp/scratch/ux-audit/v402-search-box-stretched.png`）：输入 `研发` 后实测 `.dsha-search-box` 总宽 `282px`，输入框 `<span>` 仅宽 `130px`，而 `button[aria-label="清除搜索"]` 被撑宽至 `130px`（整整 50%），且框内同时可见原生蓝色 `×` 与自定义 `×`。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 421–445 行：
  ```css
  .dsha-search-box>* {
    flex:1;
    min-width:0;
    border:0!important;
    background:transparent!important;
    padding:0!important;
    height:100%!important;
  }
  ```
- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 第 153–155 行在 `.dsha-search-box` 下同时渲染 `NInput` 与条件性的清除 `NButton`（`query !== '' ? NButton(...) : null`）。选择器本意是仅作用于输入框包装层（对照第 359 行 `.dsha-quick-bar > span`），写成 `>*` 后错误命中了清除 `<button>`。

## 复现
1. 打开「记忆与成果」（左下角「记忆」）。
2. 点击顶部右侧搜索框 `搜索记忆、待办或交付…` 并键入任意字符（如 `a`）。
3. 观察搜索框布局（或审查清除按钮的 `getBoundingClientRect().width`）：清除按钮拉伸至与输入框等宽（占搜索框约 50%），点击搜索框右半空白区域会直接清空输入。

## 修复方案（候选，未选定）
- 方案 A（收窄选择器为 `.dsha-search-box > span` 或显式类名）：为 `NInput` 与清除按钮分别设语义类（如 `.dsha-search-input { flex: 1; min-width: 0; }` 与 `.dsha-search-clear { flex: none; }`），或将 `.dsha-search-box > *` 收窄为 `.dsha-search-box > :not(button)`。代价：改动极小，零结构风险，且若用显式类名可抗未来 `NInput` 内部 DOM 调整。
- 方案 B（去掉外层 `!important` 覆盖、直接使用原生 `NInput` 形态并附固定宽清除槽）：重构 `.dsha-search-box` 避免 4 条 `!important` 覆盖。代价：同时压降 Gate 7b `!important` 债，但需同步微调暗/明双态边框对齐。

## 修好定义

- theme-styles.ts 收窄为 .dsha-search-box > :not(button) { flex: 1; min-width: 0 } 与 > button { flex: none } 并隐藏原生 ::-webkit-search-cancel-button，清除按钮不再横向拉宽。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 5 · Wave 5）
- 关联验证套件：[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
