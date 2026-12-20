---
status: 已结
opened: 2026-12-20
---

# 收口：左栏三视角可折叠看板（Matters / Topics / Roles）与多 Role 协作原生透视

> 立卡：2026-12-20 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 全量单测/HMR/真 Chromium CDP 8/8 + 真 DeepSeek 归档召回探针 + pnpm check/e2e/walk:dirty 全绿，发布 0.5.0 ｜ 结案：2026-12-21

## 外部结果三要素

- **触发**：左栏当前强制平铺 `Matters` 与 `Topics`（均不可折叠），`Roles`（幕僚席位）隐藏在底部 `Team` 全屏页；且 `Personal Assistant` 锚点会随外层滚动容器滚出视口，一件事派给多个 Role 协作时缺乏统一的角色视角观察与只读过程透视入口。
- **用户得到**：
  1. 左栏顶部 `Personal Assistant` 锚点永久吸顶不滚丢，下方 `Matters` / `Topics` / `Roles` 三大视角平级独立可折叠（状态持久化，合上保留计数与紧急徽章，联合搜索自动展开并在清空后恢复原折叠态）；
  2. 左栏行支持 DSH 0.3.0 原生 `application/x-dsh-session` 拖拽到右栏分栏并排对照；
  3. 事项与角色双向关联（以 `specialistChildren` 为持久主索引），左栏悬停双向高亮、`Roles` 行附无副作用的事项快捷跳转菜单；
  4. Matter 顶栏与 `进展与成果` 展示参与协作的 Roles 并支持一键打开原生右栏只读过程预览；Role 1v1 顶栏与 `进展与成果` 展示在办事项并支持跨会话透视其子代理运行过程。
- **完成条件**：`pnpm build`、`pnpm typecheck`、`pnpm lint`、`pnpm dup`、`pnpm test`、`pnpm verify`、`pnpm e2e`、`pnpm walk:dirty` 全部绿灯，切片台账逐项有真实命令输出。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 [docs/contracts/product.md](../../../docs/contracts/product.md)、[面向普通用户的桌面 UX 与薄壳行动看板](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)、[多事项隔离专事与原生子代理](../../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md)、[同屏双聊天框右抽屉与脱离 DSH 原生的自造 UI 壳](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)、[_backlog/triggers.md](../../triggers.md) 与同题调研 [261220-sidebar-multi-lens-board.md](../../research/261220-sidebar-multi-lens-board/261220-sidebar-multi-lens-board.md)。不触碰 `vendor/dsh`，不禁用 `ui-sidebar`，不自造双聊天抽屉或左栏树状连线。
- 姊妹卡衔接：`已归档 (N)` 已在姊妹卡 [261221-reversible-archive-and-dual-recall.md](261221-reversible-archive-and-dual-recall.md) 中从 `Matters` 内升格至左栏底部统一顶层保险箱（混排已归档 Matters 与 Topics）。
- 独立对抗审查（对照 `vendor/dsh` 0.3.0 源码）已发现并修正 7 处关键设计风险，无遗留待拍板项。

## 方案与取舍

1. **子代理只读预览采用真实 `mode: 'continuable'` + 原生 `conversation.composer`（`priority: 5`）**：`vendor/dsh/packages/api/session-controller/src/history.ts:100` 对模式不匹配的 `mode: 'one-shot'` 硬拒 `subagent/unauthorized`；改为保持真实 `mode: 'continuable'`，在 `conversation.composer` 链 `priority: 5`（高于 `ui-subagent` `-10` / `ui-user-questions` `0` / `ui-approval` `1`，确保审批与提问优先）为本包专席子代理提供只读预览条与回专事 / 1v1 按钮，杜绝绕过主理人的幽灵续聊。
2. **左栏吸顶采用 DSH `sidebar.workspaces` 原生 `100cqh` + `useSectionScroller` 契约**：不用 `position: sticky`（会在透明背景与 macOS vibrancy 下透字且无滚动条）；按 `WorkspaceBrowser.module.css` 设 `max-height: 100cqh` + `useSectionScroller().bindScrollerRef` + `@container scroll-state(scrollable: bottom)`，让 `homeAnchor` 留在 `.boardScroll` 之上的常规 flex 流中。
3. **角色运行态以 `activeDispatches` 为持久权威，`useSessionStatus` 仅做 OR 促进**：`ui-session-status` 会删除不在 `list.byId` 的子代理 running 状态，故根会话 `currentSessionId` 吃 0 延迟原生状态，子代理以 `activeDispatches` 为主、`useSessionStatus` 与 `sessionsById` 只做 `||` 补强；Matter↔Role 关联以 `MatterRecord.specialistChildren` 为主索引（免疫 `dispatches.json` 50 条截断），按 `(matterId, seatId)` 去重并过滤已停用/已删除席位，保留 `root-session` 回退兼容且 `parentSessionId` 取 `dispatch.fromSessionId ?? matter.sessionId`。
4. **左栏 `Roles` 采用扁平两行 + 悬停双向高亮 + 门户化 `NMenu` 跳转**：放弃在 240px 窄栏内就地展开 Matter 子树（会造成重复事项树、选择态冲突与误点懒建 1v1 空会话）；点击右侧事项计数按钮打开 portal `NMenu` 直接跳转 Matter，零 `seat-direct` 副作用；Role 行使用 `dsha-board-role-*`（绝不用 `dsha-board-item-*`，以免破坏 `webui-ux-walk.ts` 事项计数对账）。
5. **原生拖拽分栏使用外层 `<div draggable>` + 严格门控**：不用 `<button draggable>`，并复用 `isSessionDraggable` 排除缺失、空白、已归档、当前主屏或全局面板态下的行，且绝不把 `childSessionId` 塞进 `application/x-dsh-session`。
6. **Matter 顶栏参与角色条响应式收敛**：宽容器（`> 640px`）最多内联 2 枚徽章 + `+N` 菜单；`<= 640px` 自动折叠为单个 `N 席 ▾` 紧凑菜单胶囊，保证 `1280×800` 分栏、`720×450` 与 `390×844` 不触发 `header-title-crushed` 或重叠告警。
7. **共享逻辑下沉 Layer 0 `src/client/contract/`**：`role-projection.ts`、`navigation.ts` 与 `ids.ts` 集中承载投影、持久化、拖拽门控与预览导航，满足 Gate 2 分层图与 `jscpd` 零克隆门禁。

## 验收标准

- [x] `homeAnchor` 在 `sidebar.workspaces` `100cqh` 滚动契约下不随列表滚丢，`.boardScroll` 接入 `useSectionScroller` 并保留原生滚动条与焦点环留白。
- [x] `Matters` / `Topics` / `Roles` 三块独立可折叠并持久化至 `BOARD_FOLDS_STORAGE_KEY`，合上时保留计数与纯英文/中文紧急徽章（`en-us-dark-chrome-zero-cjk` 零 CJK 泄漏）。
- [x] 联合搜索跨 `Matters` / `Topics` / `Roles` / `Archived` 过滤，命中区自动展开，清空恢复搜索前折叠态。
- [x] `Roles` 行扁平两行、无 `dsha-board-item-*` 污染、点击计数菜单跳 Matter 不触发 `seat-direct`、悬停双向高亮；有效行支持 `application/x-dsh-session` 拖拽分栏。
- [x] Matter 顶栏与 `进展与成果` 展示参与 Roles 并支持 `mode: 'continuable'` 右栏只读预览；Role 1v1 顶栏与 `进展与成果` 展示活跃参与事项并支持跨会话预览。
- [x] `conversation.composer` (`priority: 5`) 对本包专席子代理在无 `pendingInteraction` 时显示只读预览条，存在审批/提问或非子代理会话时返回 `null`，卸载/HMR 干净回收。
- [x] `pnpm build` / `pnpm typecheck` / `pnpm lint` / `pnpm dup` / `pnpm test`（953/956 初跑后修复 3 项客户端断言，16/16 客户端 147/147 全绿）/ `pnpm verify`（17/17）/ `pnpm e2e`（12/12）/ `pnpm walk:dirty`（`walk: green`）全绿。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S0 | 立卡与 research 血缘回链 | 已完成 | 本卡 + `_backlog/issues/README.md` + `research/261220-sidebar-multi-lens-board/README.md`（已定性） |
| S1 | Layer 0 `ids.ts` / `navigation.ts` / `role-projection.ts` | 已完成 | `useNativeBoardContext` 复用消除 `jscpd` 重复；`pnpm typecheck` 5/5 绿 |
| S2 | `subagent-preview-composer.tsx`（`priority: 5`）与装配 | 已完成 | Rung 2 选择器/按钮测 + Rung 3 `slot-runtime-integration.spec.ts` 挂卸/HMR 绿；`pnpm docs:atlas` 已刷新图谱 |
| S3 | 左栏三视角折叠看板、`100cqh` 滚动、双向高亮与原生拖拽 | 已完成 | `action-board-and-native-ux.spec.ts` 27/27 绿 + `walk:dirty` `focus-ring-sweep` / `cross-panel-badge-and-board-sync` / `en-us-dark-chrome-zero-cjk` 绿 |
| S4 | Matter / Role 顶栏与 `进展与成果` 协作视图 | 已完成 | `action-board-and-native-ux.spec.ts` 27/27 绿 + `walk:dirty` 6 视口（`1440x900`–`390x844`）零标题挤压与重叠 |
| S5 | 契约更新、单测/HMR 测与全量门禁 + 真浏览器走查 | 已完成 | `docs/contracts/product.md` 已同步，`pnpm docs:atlas` 已刷新图谱；Owner Agent Note [2026-11-29-ordinary-user-ux-shell-redesign.md](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md) 已就地增补；真 Chromium CDP 交互探针 8/8 全绿（含三视角重载持久化、Role 悬停双向高亮与 portal `NMenu` 跳转零 `seat-direct`、右栏真实 `subagentchat` 挂载 `priority: 5` 只读预览条、`application/x-dsh-session` 拖拽载荷校验）；修复实测暴露的 2 处真缺陷（链式槽位 `selected` → `matched`、`specialistChildKey` 重载水合竞态） |

## 仍未取（合入前最后收口项）

无（版本号已统一落位至 0.5.0 / 界面单源透出 v0.5.0，已就地增补 Owner Note 并完成归档与发布验收）。

## 关闭条件

全部切片台账达标、全量门禁与真浏览器探针绿灯，经用户审阅确认后将本卡 `git mv` 归档至 `_backlog/_archive/settled_issues/`。
