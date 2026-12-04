---
status: 已结
opened: 2026-12-04
---

# 方案 A+（DSH-Native 终版）落地：薄壳左栏行动看板 + 全原生 DSH 机制协同

> 立卡：2026-12-04 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 3 切片全部落地，`pnpm check`（339 tests + 17/17 gates）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty`（1600/1440/1280 全绿 + 截图视觉复核修复 `.selected` 样式冲突）全绿；用户 2026-12-04 确认实现早已达成并批准结卡归档（研究目录 `261203-main-vs-sub-conversation-ux/` 一并迁入 `_archive/research/`） ｜ 可关闭：是

> 来源：用户审定终版交互体验并明确要求「最大化充分利用 DSH 原生组件与原生机制，尽量不自造轮子」，经核验 `vendor/dsh` 真实源码后收口为本 DSH-Native 终版实施卡；完整设计见 [261204-final-ux-spec.md](../research/261203-main-vs-sub-conversation-ux/261204-final-ux-spec.md) 与视觉原型 [proto-final-executive-ux.html](../research/261203-main-vs-sub-conversation-ux/proto-final-executive-ux.html)。

## 外部结果三要素

- **触发**：面向非技术管理者的「私人幕僚台」当前沿用 DSH 扁平会话列表，主理人与专项对话视觉同质、`首/事/话/财` 与 `⊕ 新会话` 导致迷路与误建空白会话，多处重复橙灯告警制造压迫感，且待拍板项仍需手工打字回复；同时需避免在 DSH 之外重造平行 UI 框架。
- **用户得到**：一套**零 Agent 黑话、安静顺手、且 90% 能力直接坐享 DSH 原生品质**的桌面高管工作台——
  1. **左栏极薄行动看板**：顶部固定「私人主理人」大锚点，下方「手头的事」按原生实时状态自动分桶（`等你拍板` → `办理中` → `已交卷` + 折叠 `已归档`），底部 `sidebar.footer.action` 放 `记忆 / 规矩 / 幕僚`，Brand 点击安全回主场并隐藏 `⊕ 新会话`；
  2. **主画布纯白主场 vs 暖纸卷宗双境**：100% 复用原生 `ui-chat`，仅靠 `data-dsha-surface` 色温差 + 增量顶栏 `← 私人主理人` / `✓ 办完归档`（联动原生归档与撤销）让人 0.2 秒分清身在何处；
  3. **拍板、幕僚、交付、窄屏全吃 DSH 原生**：待拍板直接走原生 **`ui-user-questions`**（`ask_user_question` + `(推荐)` 自动预高亮选项芯片），幕僚过程透视直接复用原生 **`ui-subagent`**，文件交付走原生 **`ui-deliverables`** 并仅在右栏单槽叠加 `SourceLinkedReader` 离线复算核验，窄屏开右栏自动收左栏直接交给原生 **`ui-layout`**；
  4. **单点降噪 + 防错兜底**：左栏是唯一常驻待拍板总看板，主场 `ambient-dock` 仅留临时轻确认（新文件/记忆，无事 0px）；新事项静默落卡不抢焦点；主场随口提及活跃事项自动路由转交并回一行轻回执。
- **完成条件**：3 个精简垂直切片全部落地并通过 `pnpm check`、DSH 插件五级测试台阶（导出守卫 → 行为 spec → HMR-safety → REAL 组合 → 转录/实机）及 1440px/1280px 深浅双态 CDP 实机验收，全程零触碰 `vendor/dsh` 且 Gate 1–16 全绿；结卡时就地更新现行契约 [docs/contracts/product.md](../../../docs/contracts/product.md) 与既有 owner note [2026-11-29-ordinary-user-ux-shell-redesign.md](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)（故 `去向：none`，不另建重复 note）。

## 已知与未决

- **已拍定（规格与源码依据均已核实）**：
  - 终版规范（含 5 处 DSH 原生减法清单）：[261204-final-ux-spec.md](../research/261203-main-vs-sub-conversation-ux/261204-final-ux-spec.md)
  - 终版视觉原型：[proto-final-executive-ux.html](../research/261203-main-vs-sub-conversation-ux/proto-final-executive-ux.html)
- **已核 `vendor/dsh` 原生能力底座（零碰 `vendor/dsh`）**：
  - `ui-user-questions`（`QuestionComposer.tsx`）+ `tool-ask-user`（已装在 `cabinet-general`）：原生提供选项芯片、`(推荐)` 预高亮、行内自定义、多题切换、`userQuestions` 跨刷新投影、侧栏 `pendingInteraction` 联动与 `QuestionReplyView`；
  - `ui-layout`（`AppFrame.tsx`）：原生提供窄视口打开右栏自动折叠左栏与拖拽列宽解算；
  - `ui-subagent`（`SubagentHeaderLineage.tsx`）：原生在 `conversation.session.header.actions` / `lineage` 提供 `SubagentCatalogAction` 与右栏分栏 `subagentchat`；
  - `ui-deliverables`（`Deliverables.tsx`）：原生提供 `present`、`PresentedFileCard`、行内文件链接点击预览与 `deliverables.file.actions` 扩展槽；
  - `ui-workspace` + `ui-session` + `ui-primitives`：全局标准 Hook（`useSessions` / `useSessionStatus` / `useWorkspaces` / `usePanelInfo`）、`uiWorkspace.openSession` / `archiveSession` / `unarchiveSession`（自带运行中拦截与撤销 Toast）、以及 `Button / Tag / StateDot / Pill / HoverCard / Tooltip / Switch / DiffBlock / Toast`；
  - `sidebar.workspaces` 支持 `priority: -10` 阴影覆盖（不重声明 `ui-workspace` 子槽，HMR/卸载自动回退原生 `WorkspaceBrowser`）；`sidebar.footer.action` 位于 `设置` 上方；`ConversationContent.tsx` 原生输出 `data-conversation-session={sessionId}`。
- **未决问题**：无；等用户审阅本终版后下达开工指令（`待落地` 不等于自动授权开工）。

## 方案与取舍

- **为什么选择「全原生 + 仅一处 ~180 行左栏薄壳」而非「全自造」或「完全不动左栏」**：
  - 相比全自造版：砍掉 5 个平行子系统（自造芯片拍板框、自写窄屏监听、自画幕僚下拉、自造文件卡体系、自建归档撤销 Toast），代码量缩减 60%+，深浅主题/快捷键/IME/跨版本升级全吃原生红利；
  - 相比完全不动左栏：原生 `WorkspaceBrowser` 只支持工作区/单列表，无法提供管理者最关键的「私人主理人大锚点 + 等你拍板/办理中/已交卷」三段行动分桶；仅用 ~180 行薄壳阴影 `sidebar.workspaces` 并 100% 复用原生 hooks/services/primitives，以最小代价换取最大产品区分度，且 HMR/卸载可无损回退原生。
- **已淘汰方案**（研究目录旧稿已清理，不再复活）：方案 A v1（双聊天框右抽屉）、方案 A+ 早期自造版、方案 B（树状挂靠房间）、方案 C（零列表顶部胶囊）。

## 验收标准

1. **Slice 1 · 左栏薄壳行动看板与入口收口**
   - `sidebar.workspaces`（`priority: -10`，~180 行薄壳，不重声明 `ui-workspace` 子槽）呈现「私人主理人」永驻大锚点 + 「手头的事」（仅非空分组：`等你拍板` / `办理中` / `已交卷` + 折叠 `已归档`），直接消费 `useSessions` / `useSessionStatus` / `useWorkspaces` / `uiWorkspace` / `ui-primitives`，后台专席不混入左栏；
   - `记忆` / `规矩` / `幕僚` 迁入原生 `sidebar.footer.action`（紧贴 `设置` 上方），撤销重复 `sidebar.panellist` 行；
   - Web 端点击左上角 Brand 永远回到「私人主理人」，作用域 CSS 隐藏 `⊕ 新会话`，原生 `ui-sidebar` 保持启用（Gate 3 绿），HMR/卸载自动回退原生 `WorkspaceBrowser`。
2. **Slice 2 · 主画布暖纸双境、单点降噪与原生顶栏/交付接通**
   - 根态随活跃会话同步 `data-dsha-surface="lobby" | "matter"`，纯 CSS 呈现纯白主场 vs 暖纸活卷宗与事项输入框语境（100% 复用原生 `ui-chat`，不阴影覆盖 `conversation.header`）；
   - 事项顶栏增量挂 `← 私人主理人` 与 `✓ 办完归档`（联动原生 `uiWorkspace.archiveSession` 及其运行中保护/撤销 Toast），幕僚过程透视直接复用原生 `ui-subagent`（`SubagentCatalogAction` + `subagentchat`）；
   - 单点提醒成立：主场顶栏在左栏展开时不重复展示橙色待拍板告警，仅左栏折叠为图标轨时按需补显；主场 `conversation.input.dock` 清退事项重复播报，仅留桌台新文件与记忆轻确认（无事 0px）；
   - 常规交付走原生 `ui-deliverables`（`present` + `PresentedFileCard`），通过 `deliverables.file.actions` 与右栏单槽 `SourceLinkedReader` 叠加「离线算术复算核验」（右栏单槽复用不堆多 Tab）；窄屏开右栏自动收左栏由原生 `ui-layout` 接管（零自写视口监听）；主视图消灭全部 Agent 技术黑话。
3. **Slice 3 · 原生 `ui-user-questions` 拍板、静默立项与主场随口转交**
   - `cabinet-general` Skill/Prompt 引导待拍板问题优先调用原生 `ask_user_question`（推荐首选项带 `(推荐)`，由原生 `QuestionComposer` 自动预高亮渲染芯片并同步左栏 `等你拍板`）；主页事项卡桥接原生 `userQuestions` 投影支持原地快批（保留旧 `README` `pendingItems` 的 `ui-primitives` 轻兜底）；
   - `cabinet_open_matter` 静默落卡不自动弹窗抢焦点；主场随口补充已有活跃事项时主理人路由转交对应事项并返回简洁一行回执，不重复立项。
4. **全局工程与测试地板**
   - 零修改 `vendor/dsh/`（Gate 5 绿）；
   - 客户端改动按 [`docs/testing.md`](../../../docs/testing.md) §五五级台阶交付（导出守卫 + 行为 spec + HMR-safety + REAL 组合 + 实机证据）；
   - `pnpm check`（`typecheck` + `test` + `verify`）全绿，1440px/1280px 浅深双态实机 CDP 验收通过。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| Slice 1 · 左栏薄壳行动看板与入口收口 | `action-board.ts`（`sidebar.workspaces` `priority: -10` 薄壳 + `sidebar.footer.action`）、`brand-and-home.ts`（安全回主场 + 放行 `.railMark`）、`chrome/theme.ts`（隐藏 `.newSession`） | 已完成 | `tests/client/action-board-and-native-ux.spec.ts`（Rung 2）；`tests/client/slot-runtime-integration.spec.ts`（Rung 3 HMR-safety + 回退原生 `WorkspaceBrowser`）；`pnpm walk:dirty` 1440/1280 截图复核（发现并修复 `.active` 桶名冲突→`.selected`） |
| Slice 2 · 主画布暖纸双境、单点降噪与原生接通 | `sidebar-slots.ts`（`data-dsha-surface` + `header.actions` `← 私人主理人` + `✓ 办完归档` 联动原生 `uiWorkspace.archiveSession` + 折叠轨兜底胶囊）、`ambient-dock.ts`（清退重复事项告警）、`matter-cards.ts`/`reader-tab.ts`（右栏单槽 `preferNewPane: false`）、`chrome/cards.ts`/`session-views.ts`（去黑话） | 已完成 | `tests/client/cabinet-ui-slots.spec.ts`（23/23）；`tests/client/action-board-and-native-ux.spec.ts`；`pnpm cdp:journeys`（J1–J5 全部通过，`consoleProblems=0`）；`pnpm walk:dirty`（`dsha-classes-defined missing:[]` + `no-translucent-dock-warn-pill` 全绿） |
| Slice 3 · 原生拍板、静默立项与随口转交 | `matter-cards.ts`（原生 `userQuestions` 投影芯片桥接与 `reused=true` 回执）、`roster-bridge.ts`（`openMatter` 活跃事项复用转发与污点继承）、`decision-routing/SKILL.md`（纯英文 `ask_user_question`/`(recommended)`/随口转交规范）、`docs/contracts/product.md` & `notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md` 同步 | 已完成 | `tests/client/action-board-and-native-ux.spec.ts`（原生 `userQuestions` 芯片预高亮 + `remote.userQuestions.answer`）；`tests/host/ifc-taint-hardening.spec.ts`（真实宿主 `openMatter` 复用与污点继承）；`pnpm check` 全绿（339 tests + 17/17 gates） |

## 仍未取

- 无。3 个切片代码、契约与既有 note 均已同步且全门禁 + 实机 CDP 绿灯；用户 2026-12-04 确认实现早已达成并批准结卡，本卡与研究目录 `261203-main-vs-sub-conversation-ux/` 已于同次改动一并迁入 `_archive/`。

## 关闭条件

- 3 个切片全部完成并通过 `pnpm check` 与 1440px/1280px 浅深双态实机 CDP 验收；
- 就地更新现行产品契约 [docs/contracts/product.md](../../../docs/contracts/product.md) 与既有 owner note [2026-11-29-ordinary-user-ux-shell-redesign.md](../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)；
- 完成审查记录（`审查：`），将本卡翻为 `status: 已结`、`可关闭：是` 并归档至 `_backlog/_archive/settled_issues/`，同时随最后一个活消费者离开将研究目录 `_backlog/research/261203-main-vs-sub-conversation-ux/` 原样迁入 `_backlog/_archive/research/`。
