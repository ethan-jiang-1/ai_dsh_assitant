---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-506：跨事项「N 件其他事项等你拍板」胶囊被永久 `display:none` 隐藏，生产环境没有解隐信号

> 严重级别：P1（当你在专事里、别的专事正在等你拍板时，唯一跨事项提醒永远不出现；“其他事项”告警功能实际不可用）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `conversation.module.css`：`.collapsedAlert { display: none }`，只有 `[data-sidebar-collapsed] .collapsedAlert { display: inline-flex }` 解隐。
- 全仓生产代码没有设置 `data-sidebar-collapsed`；唯一 setter 在测试夹具 `tests/client/action-board-and-native-ux.spec.ts`。该胶囊挂在 `conversation.session.header.utilities`（主画布），即使侧栏折叠，宿主也不会把 attribute 加到它的祖先上。
- `sidebar-slots.tsx` 的兄弟代码用 `[inert]` 判断折叠，而不是该 attribute。

## 根因（读码确认）

胶囊的可见性绑定在一个只由测试写入的假设 attribute 上；生产折叠信号与 CSS 选择器不匹配。

## 复现

1. 在存在两个待拍板专事时进入其中一个专事。
2. 观察头部 `[data-testid="dsha-header-collapsed-alert"]` 已渲染但 computed `display:none`。
3. 无论如何折叠左栏，它都不会出现（生产代码不写 `data-sidebar-collapsed`）。

## 修复方案（选定）

把 `.collapsedAlert` 默认改为可见（`display: inline-flex`），只在确有“侧栏展开且空间不足”的宿主信号时隐藏；若必须折叠才显示，改用真实的 `[inert]`/响应式媒体查询信号，并删除测试专用 attribute 假设。

## 修好定义

存在其他待拍板事项时胶囊可见且可点击；折叠/展开侧栏不产生永久隐藏；测试不再依赖手写 `data-sidebar-collapsed`。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
