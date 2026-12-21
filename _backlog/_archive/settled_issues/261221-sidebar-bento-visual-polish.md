---
status: 已结
opened: 2026-12-21
---

# 左栏三视角行动看板：方案 B（Apple Bento 分舱卡片 + 莫兰迪徽章）视觉精修

> 立卡：2026-12-21 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在（用户选定方案 B 分舱卡片并授权静默自主落地） ｜ 去向：none ｜ 可关闭：是 ｜ 审查：user — 用户实机目视验收满意并确认结卡归档；agent — 实机截屏 + `pnpm check`（965/965 + 17/17）+ `pnpm cdp:journeys`（12/12）+ `pnpm walk:dirty` 全绿 ｜ 结案：2026-12-21

**外部结果与当前情况：** 用户在 [sidebar-visual-polish-prototype.html](../research/261221-sidebar-visual-polish/sidebar-visual-polish-prototype.html) 评审中选定 **方案 B · 分舱卡片（Apple Bento）**，授权静默自主落地；本卡追踪主题底托、字号网格重建、三视角独立 `12px` 分舱卡片、莫兰迪低饱和实心角色徽章与实机验证。

## 外部结果三要素

- **触发**：实机截屏暴露左栏三视角行动看板存在 6 类视觉与排版缺陷——`--dsha-text-size` 导致 `14px` 字号膨胀与层级倒挂、左/右轴线错位、行尾归档按钮隐形占位 `24px` 切短选中卡片、`Topics` 头部/行内重复蓝框且基线下沉、`Roles` 空闲绿点孤悬且副标题重复计数、`Archived` 底部无净空被 `scrollFade` 遮挡且每行重复刷屏。
- **用户得到**：在微深侧栏底托上清晰物理分舱的 `私人主理人` 锚点、独立全局搜索槽、`手头的事` / `分话题` / `幕僚角色` 三张 `12px` 圆角浅面卡片、低饱和莫兰迪实心角色徽章（仅 `waiting`/`running` 亮头像角标）、零占位悬停归档按钮与底部清爽单行 `已归档` 折叠区。
- **完成条件**：`pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty` 与实机截屏目视验收全绿，且 `vendor/dsh` 保持零改动。

## 已知与未决

- **历史 ADR 与否决边界核对**：已查 `docs/contracts/product.md`、`notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md` 与 `notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`：
  - 保留原生 `ui-sidebar`（Gate 3），严禁改动 `vendor/dsh/`；
  - 延续单槽 `sidebar.workspaces`（`priority: -10`）极薄行动看板契约，不造平行 UI 壳或双聊天框；
  - 所有 `data-testid` / `data-dsha-*`、拖拽 `application/x-dsh-session`、三视角持久化折叠与可逆归档行为保持兼容。
- **未决**：无（用户已实机目视验收满意并结卡归档）。

## 方案与取舍

依据调研 [261221-sidebar-visual-polish.md](../research/261221-sidebar-visual-polish/261221-sidebar-visual-polish.md) 与交互原型 [sidebar-visual-polish-prototype.html](../research/261221-sidebar-visual-polish/sidebar-visual-polish-prototype.html)，选定 **方案 B（Apple Bento 分舱卡片）**：

- 对比方案 A（极简平铺细线），方案 B 通过略深底托（`--dsw-specific-sidebar-fill`: light `#eaedf2` / dark `#0a0a0e`）与独立 `12px` 圆角浅面卡片（`0.5px` 细边线 + 微阴影）提供最高的三块模块边界辨识度；
- 对比方案 C（极限单行压缩），方案 B 保留舒适呼吸感与状态胶囊可读性；
- 角色徽章统一使用 CSS `color-mix()` 从席位声明颜色动态生成低饱和莫兰迪实心方圆标，核心运行时零席位 ID 硬编码。

## 验收标准

1. `board.module.css` 清除全部 9 处 `var(--dsha-text-size, ...)` 误用，重建清晰字号阶梯（标题/子栏/正文/副文/底部三键），无 `14px` 膨胀与层级倒挂。
2. `私人主理人` 锚点、独立全局搜索槽、`手头的事` / `分话题` / `幕僚角色` 渲染为独立 `12px` 圆角 Bento 分舱卡片（`overflow: visible` 防焦点环裁切），三块头左右轴线对齐、旋转箭头 `150ms` 平滑过渡。
3. 行尾快捷归档按钮改为绝对定位浮层（静息态 `0` 宽度占位），选中卡片左右边缘与分舱对齐；单桶 `done` 事项子胶囊省略重复计数。
4. `分话题` 去除标题与行内重复 `[话]/[T]` 方块，改为 `30px` 居中单行配线性对话图标。
5. `幕僚角色` 徽章采用 `color-mix()` 莫兰迪低饱和实心圆角方块（`25×25px`），仅 `waiting` / `running` 态亮右下角 live 状态点，副标题去掉重复的 `参与 N 件事 ·` / `N matters ·` 前缀。
6. `已归档` 位于分舱外底部，标题与计数分离对齐，展开态改为 `28px` 单行紧凑，`.boardScroll` 底部留 `24px` 净空避开 DSH `.scrollFade`。
7. 所有可交互控件使用 `outline-offset: -2px` 内嵌焦点环，零 `ringCutBy` 裁切、零 `!important`、零 `[class*=]`；`pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty` 与实机截屏验收全绿。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 主题底托与字号网格重建 | 调整 `--dsw-specific-sidebar-fill`（light `#eaedf2` / dark `#0a0a0e`），清除 `board.module.css` 全部 `var(--dsha-text-size)` 泄漏，去除 `role-projection.ts` 重复计数前缀 | 已完成 | `theme.ts`、`role-projection.ts`、`board.module.css`、`pnpm docs:atlas` 已更新；`tsc` 5 工程、`oxlint`、`jscpd` 0 重复全绿 |
| S2 Bento 分舱结构与行级精修 | 重构 `action-board.tsx` 与 `board.module.css`：独立搜索槽、三块 Bento 分舱、莫兰迪微徽章与角色角标、浮层归档按钮、居中单行分话题、紧凑单行已归档与 `24px` 底部净空 | 已完成 | `action-board.tsx` 与 `board.module.css` 落地（含选中行/归档区分割线微修），`vendor/dsh` 零改动 |
| S3 测试补强、CDP 几何/旅程验收与实机视觉确认 | 更新/补齐单测断言，跑 `pnpm cdp:journeys`、`pnpm walk:dirty`、`pnpm check` 与 `pnpm start --fresh` 实机截屏放大复核 | 已完成 | `action-board-and-native-ux.spec.ts` 与 `companion-and-provenance.spec.ts` 56/56、`pnpm cdp:journeys` 12/12（`approvalAsks=0`）、`pnpm walk:dirty` 6 视口全绿、实机截屏复核（`consoleErrors=[]`、`networkFailures=[]`）、`pnpm check` 965/965 + `pnpm verify` 17/17 通过，用户实机目视验收满意 |

## 关闭条件

全部切片完成、机械与实机视觉证据全绿、用户目视确认后翻 `status: 已结`、`可关闭：是` 并移入 `_backlog/_archive/settled_issues/`。
