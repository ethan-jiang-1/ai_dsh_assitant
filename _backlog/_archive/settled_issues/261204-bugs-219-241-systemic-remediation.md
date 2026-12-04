---
status: 已结
opened: 2026-12-04
---

# BUG-219–241 系统性收口：状态机闭环、原生槽位桥接、表单并发与视觉阅读器修复

> 立卡：2026-12-04 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 代码与语义自审 + `pnpm check`（54 文件 / 349 用例 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）

> 来源：用户指定作为 owner 自主系统性排查并修复 [`../fixed_bugs/`](../fixed_bugs/README.md)（原 `_backlog/bugs/`）全部 23 张活跃缺陷卡（`BUG-219`–`BUG-241`），严格遵循 `vendor/dsh` 只读铁律（Gate 5）、客户端 `<= 3,000` LOC 预算（Gate 7b）与 [docs/testing.md](../../../docs/testing.md) 五级测试台阶。

## 外部结果三要素

- **触发**：实机 CDP 探索与源码审计集中暴露 `BUG-219`–`BUG-241` 共 23 个缺陷（8 个 P1 + 15 个 P2），集中体现在六大系统性成因：状态机/事件订阅未闭环、原生投影/快捷键/槽位生命周期误用、表单与并发缺少统一护栏、跨表面视图派生口径分裂、英文/标点本地化遗漏，以及窄视口/阅读器样式与解析器边界缺口；同时 `src/client/` 曾达 `2,997 / 3,000` LOC，必须边重构精简边修复。
- **用户得到**：
  1. **状态机与席位安全闭环**：无交付物归档专项重开不再卡死「办理中」；原生 `Alt+Cmd+A` 归档与 `matters.json` 双向同步；归档自动携带 `stopActivity: true` 并暴露失败；主理人席位不可被降档或剥夺调度权；`pendingQuestion` 与长历史 `activeDispatches` 全表面口径一致；
  2. **原生投影、分支与快捷入口补全**：客厅未挂载专项的原生 `userQuestions` 通过 `sessions.list.projectionsBySession` 实时显现并支持多选/自定义输入及错误提示；`cabinet_open_matter` 同轮不再叠加两张重复专项卡；左栏看板接回分支/分话题入口与 `Alt+Cmd+K` 搜索，且 `Alt+Cmd+N` 在弹窗打开时不穿透切走；
  3. **面板草稿、表单、并发锁与错误反馈**：档案未保存草稿跨面板保留；记忆搜索覆盖冲突/提案/待复审并去除逾期重复渲染；冲突操作加 `busy` 防连击 409；空白改口径前后端双拒；`AmbientDock` 对齐焦点派单动作、信任冲突优先并隔离专事内全局泄漏；`pinMemory` 失败给明确提示；席位表单自动并入未点「添加」的目录并本地化校验错误；
  4. **视觉对比、排版、阅读器与本地化**：窄轨 `.dsha-board-rail` 受滚动约束零重叠；窄屏折叠提醒带 `title` 与短后缀不溢出；暖纸输入渐隐底与 `.dsha-nav-badge` 对比度达 WCAG AA；阅读器切换交付物重置滚动与标签页、清除残缺中文括号并识别常见章节标题/链接且经 `extraMarkdown` 保留未解析代码块；英文模式零硬编码中文与全角标点；客户端收敛至 `2,924 / 3,000` LOC。
- **完成条件**：5 个垂直切片全部完成、`BUG-219`–`BUG-241` 全部验证归档、五级台阶测试与 `pnpm check` / `pnpm cdp:journeys` / `pnpm walk:dirty` 全绿。

## 方案与取舍

- **Slice 1 · 宿主与状态机闭环（BUG-222/223/224/228/234/235）**：`MatterRecord` 增可选 `archivedFromStatus` 记归档前状态；`RosterBridge` 监听 `domain/changed`（`workspace`）+ `reconcileActiveMatters` 对齐原生归档/解档；`closeAndArchiveMatter` 与 `archiveMatterWithToast` 均传 `stopActivity: true` 且不吞异常；`handlePostSeat` 与席位表单锁定主席位 `cabinet-general` + `canDispatch`；`matterView` 对齐 `pendingQuestion`；`mergeDispatches` 并集去重 `activeDispatches` 与 `recentDispatches`。
- **Slice 2 · 原生槽位桥接、分支会话/搜索与快捷键（BUG-219/220/225/229）**：`useNativePendingQuestions` 回落订阅 `sessions.list` `projectionsBySession`，`submitNativeQuestions` 解包 `RemoteResult` 并支持多选和自由文本；`tool.call.toolview` 退为单行轻量工具行、唯一保留 `turnTail` 完整专项卡；`brand-and-home.ts` 在弹窗期间放行 `KeyN` 并转派 `KeyK` 搜索；`action-board.ts` 接入 `primaryTopicSessionIds` 与轻量搜索框。
- **Slice 3 · 面板交互、表单校验、并发锁与错误反馈（BUG-226/227/231/232/236/237/238）**：`cabinet-panel.ts` 抽共享模块草稿缓存、加惰性 thunk 冲突 `busy` 锁、合并未点「添加」的 `newDirPath` 并前置校验色值/编辑态职责；`memory-hub-panel.ts` 单次计算逾期列表并排除重复行、全部区接入搜索过滤、前后协同拒空白改口径；`ambient-dock.ts` 绑定 `focusDsp`、可信冲突优先、专事内隐藏全局冲突与收件箱；`assistant-actions.ts` 暴露 pin 失败原因。
- **Slice 4 · 视觉对比度、排版、阅读器与本地化 + 客户端预算收口（BUG-221/230/233/239/240/241）**：`theme.ts` 修窄轨滚动、窄屏标题与折叠胶囊、暖纸 `[data-composer-seat]` 渐变与 `.dsha-nav-badge` 对比度；`reader-tab.ts` + `source-linked-reader.ts` 切换重置滚动与标签页；`reader-model.ts` + `markdown-safe.ts` 修中文括号清理、标题别名、`extraMarkdown` 代码块/非列表回退与 HTTPS 链接安全渲染；全客户端消灭硬编码 `'zh'` 与全角标点并瘦身至 `<= 3,000` LOC。
- **Slice 5 · 回归测试、实机 CDP 核验、卡片归档与全量 Note 体检**：补齐 host / client / reader 回归测试与 HMR-safety 验证，实跑 `pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty`，归档 `BUG-219`–`BUG-241` 与本收口卡并执行阶段收口 Note 体检。

## 验收标准

1. `BUG-219`–`BUG-241` 每张卡经 `修复就绪` → `修复落地` → `已修`，均具备 `## 修好定义` 与先红后绿回归验证。
2. `pnpm check`（`typecheck` + `build` + `test` + `verify` 全门禁，含 Gate 5 `vendor/dsh` 洁净与 Gate 7b 客户端 `<= 3,000` LOC）全绿。
3. `pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿，且阶段收口完成 Agent Note 体检。

## 切片台账

| 切片 | 范围 | 证据 | 状态 |
|---|---|---|---|
| Slice 1 · 宿主与状态机闭环（BUG-222/223/224/228/234/235） | `packages/cabinet-core/src/roster/matters.ts`、`roster-bridge.ts`、`cabinet-routes.ts`、`cabinet-panel.ts`、`client/api.ts`、`client/chrome/cards.ts`、`client/sidebar-slots.ts`、`client/session-views.ts` | [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)、[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) 全绿（含 409 主席位锁定、`domain/changed` 归档双向同步、`reopenMatter` 恢复状态、`stopActivity`、跨表面 `pendingQuestion` 与 `mergeDispatches`） | 已完成 |
| Slice 2 · 原生槽位桥接、分支与快捷键（BUG-219/220/225/229） | `client/matter-cards.ts`、`client/brand-and-home.ts`、`client/action-board.ts`、`client/chrome/contracts.ts`、`client/chrome/theme.ts` | [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)、[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)、[companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) 全绿（未挂载 `sessions.list` 投影、多选/自由文本/RemoteResult、分话题+搜索与 `KeyK`/`KeyN` 弹窗放行、`toolview` 单行防重复） | 已完成 |
| Slice 3 · 面板交互、表单、并发与错误反馈（BUG-226/227/231/232/236/237/238） | `client/cabinet-panel.ts`、`client/memory-hub-panel.ts`、`host/cabinet-routes.ts`、`client/ambient-dock.ts`、`client/assistant-actions.ts` | [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)、[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) 全绿（跨卸载草稿与磁盘变化警告、惰性 thunk 冲突防连击、逾期去重+全区搜索、空白改口径 400+Toast、`AmbientDock` 焦点/冲突优先/专事隔离、`pinMemory` 错误 Toast、席位自动合并目录与本地化校验） | 已完成 |
| Slice 4 · 视觉、排版、阅读器与本地化（BUG-221/230/233/239/240/241） | `client/chrome/theme.ts`、`client/sidebar-slots.ts`、`client/reader-tab.ts`、`client/home/*`、`client/hub/markdown-safe.ts`、`client/composer-controls.ts`、`client/routines-panel.ts`、`client/session-views.ts` | [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)、[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) 与 `pnpm walk:dirty`（`reader-markdown-fidelity` 全绿）；客户端 `2,924/3,000` LOC（Gate 7b 绿） | 已完成 |
| Slice 5 · 回归测试、CDP 实机与归档收口 | `tests/*`、`probes/cdp/*`、`_backlog/_archive/fixed_bugs/`、`_backlog/_archive/settled_issues/`、`notes/` | `pnpm check`（54 测试文件 / 349 用例 + 17 门禁全绿）、`pnpm cdp:journeys`（5/5）、`pnpm walk:dirty`（全绿）、23 张缺陷卡已归档并完成下方 Note 体检 | 已完成 |

## 阶段收口 Agent Note 体检（Rule 11 / agent-note-judgment §6）

- **范围**：全量扫描活跃语料（`notes/proposed/` 0 篇、`notes/implemented/` 14 篇、`notes/rejected/` 1 篇）。
- **结论**：干净结果——保留活跃 15 篇（14 `implemented/` + 1 `rejected/` `2026-11-27-v1-pivot.md`），删除 0 篇，归档 0 篇，无边界待决项。
- **新增判断**：`BUG-219`–`BUG-241` 均属现有契约与原生机制下的状态机闭环、并发锁、局部 UI 与解析器边界修复，代码与测试可完整自证且无新架构权衡，`notes/README.md` 与 `bug-fix` 默认路由适用，故去向记为 `none`。

## 关闭条件

- [x] 5 个切片状态均为 `已完成`；
- [x] `BUG-219`–`BUG-241` 全部验证归档至 `_backlog/_archive/fixed_bugs/`；
- [x] `pnpm check`、`pnpm cdp:journeys` 与 `pnpm walk:dirty` 全部通过；
- [x] 完成 `审查：agent — …`、阶段收口 Note 体检记录并归档至 `_backlog/_archive/settled_issues/`。
