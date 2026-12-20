---
topic: 左栏三视角可折叠看板（Matters / Topics / Roles）
intent: 用可交互 HTML 原型呈现对「事项 / 话题 / 角色三视角独立折叠观察」的理解，供产品确认后再决定实施卡与范围
---

# 左栏三视角可折叠看板：Matters / Topics / Roles 多维度观察

> 本文与同目录 [sidebar-multi-lens-prototype.html](sidebar-multi-lens-prototype.html) 配套。双击或用浏览器打开该 HTML 即可交互体验，零外部依赖、零网络请求。

## 一、现状问题（基于真实截图与当前代码）

当前左栏实现在 `packages/dsh-smart-assistant/src/client/board/action-board.tsx`（`sidebar.workspaces`，`priority: -10`），存在三处观察盲区：

1. **Matters 与 Topics 强制平铺**：两个区块都不可折叠，截图里 8 条 `Ready` 事项 + 7 条 `Topics` 常驻铺开，占满左栏纵向空间，且无法按需收起某一类以专注看另一类；
2. **Roles（幕僚角色）不在左栏**：各专席（机要秘书 / 调研与情报官 / 财务与数据官）藏在底部 `Team` 全屏页里，切换观察「哪位幕僚在忙 / 涉及哪些事」必须跳出当前对话与看板；
3. **缺少多维度对照视角**：底部只有 `Archived (9)` 可折叠，没有形成「按事（Matters）× 按话题（Topics）× 按人（Roles）」三张平级且互不互斥的观察透镜。

## 二、核心理解：为什么是「独立开合」而非互斥手风琴

- **三块平级、各自有开合开关（`▾` / `▸`）**：不是「点开一个就关掉另外两个」的手风琴，而是三个独立的开关——你可以同时展开 **Matters + Roles** 对照看「哪些事对应谁在忙」，也可以收起 Topics 减少噪声，或只留某一个视角专注浏览。
- **合上时仍保留关键态势信号**：区块合上后，标题行仍保留计数，并在存在「等你拍板 / 办理中」时显示轻提示徽章（例如 `1 awaiting`、`2 active`），避免折叠后漏掉急事。
- **联合搜索自动展开匹配区**：搜索框一次性过滤 Matters、Topics、Roles；搜索期间自动展开有命中的区块，清空搜索后恢复搜索前各区块的折叠状态。
- **底部 `Team` 回归配置后台**：席位新增 / 编辑 / 克隆 / `SOUL.md` 人设 / 审计流水仍留在底部 `Team`，左栏 `Roles` 只承担日常观察与快速切入。

## 三、HTML 原型中的三种方案（可一键切换）

原型顶部工具栏提供三种结构模式（支持 URL `?variant=a|b|c` 与键盘 `←` / `→` 切换）：

| 模式 | 名称 | 核心差异 | 适合回答什么问题 |
|---|---|---|---|
| **A** | 轻直连 | Matters / Topics / Roles 三区独立可折叠；点击 Role 直接进入其 1v1 专席对话；`Personal Assistant` 永驻顶部；`Archived` 收在 Matters 内 | 改动最小的情况下，三视角折叠手感是否顺滑清爽？ |
| **B** | 角色联动观察 | 在 A 基础上增加跨视角关系线索：事项行展示参与角色色点，角色行展示活跃事项数；悬停或选中某个角色时高亮其参与的 Matters（反向亦然）；点击角色时主画布顶部展示紧凑的「角色观察条」（参与事项与产出成果，可一键跳回事项） | 是否需要在左栏与主画布打通「人 ↔ 事」对照下钻？ |
| **C** | 现状 vs 新版对比 | 左边还原截图里的现状平铺布局（8 Matters + 7 Topics + 折叠 Archived，无 Roles），右边展示三视角可折叠新版，并附结构标注 | 直观对照空间利用率、扫描效率和多维度可见性的变化 |

### 原型自带辅助控制

- **一键视角预设**：`全展开`、`事+人对照`、`仅 Matters`、`仅 Roles`、`仅 Topics`、`全合上`
- **模拟忙碌/待拍板**（默认开）：在截图真实 8 条 Ready 事项之外叠加 1 条模拟「等你拍板」+ 1 条模拟「办理中」，方便体验区块合上后标题行如何透出提醒徽章；关闭后纯看截图里的 8 Ready 状态
- **Roles 含主理人**：对比 `Roles` 仅列 3 位专席 vs 同时包含主理人（`首`）
- **EN / 中文 & 浅色 / 深色**：默认英文对齐截图，可随时切到中文与深色模式检查对比度与密度
- **底部实时状态栏**：显示当前各区开合状态、当前选中项与 4 个待确认问题

## 四、架构契合与约束边界

- **槽位边界不变**：完全落在既有 `sidebar.workspaces`（`priority: -10`）单槽薄壳内，不触碰 `vendor/dsh`，不禁用原生 `ui-sidebar`，卸载/HMR 仍自动回退原生 `WorkspaceBrowser`。
- **数据来源已就绪**：现有客户端状态快照 `CabinetStateSnapshot`（`packages/dsh-smart-assistant/src/client/contract/api.ts`）已包含 `matters`、`primaryTopicSessionIds`、`manifest.seats` 与 `activeDispatches`，实现方案 A 几乎无需改后端接口。
- **不踩已否决路线**：遵守 [同屏双聊天框右抽屉与脱离 DSH 原生的自造 UI 壳](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)——不加右抽屉双聊天框，不把左栏改成复杂树状连线或零列表顶部横向胶囊，只是在现有行动看板上补齐「三视角独立折叠」。
- **示例席位数据边界**：本原型使用 `packs/executive-cabinet/` 中的真实蓝图席位与截图标题作演示；未来若落地生产代码，`packages/dsh-smart-assistant/src/client/` 仍须零硬编码席位 ID，动态读取 `state.manifest.seats`。

## 五、定案结论与向两张收口卡的演进

经对照 `vendor/dsh` 0.3.0 源码与独立对抗审查，原 4 个待确认问题全部拍板收口，并落成两张姊妹收口卡：

1. **点击 `Roles` 行行为（已定案 → 方案 B 进化版）**：点击主行直达 1v1 专席对话（保持按需懒启语义），右侧事项计数胶囊弹出门户化 `NMenu` 直接跳转参与事项（零 `seat-direct` 副作用）；配合左栏悬停双向高亮、Matter 顶栏与「进展与成果」协作视图及右栏 `mode: 'continuable'` + `conversation.composer` (`priority: 5`) 只读过程预览，避免窄栏内嵌 Matter 子树。
2. **`Roles` 列表范围（已定案）**：仅列除顶部永驻主理人锚点外的活跃专席（`disabled !== true`），避免主理人在顶置锚点与 `Roles` 列表重复出现。
3. **默认开合与持久化（已定案）**：三块平级独立开合，状态持久化至 `BOARD_FOLDS_STORAGE_KEY`（`localStorage`）；合上时保留计数与紧急徽章（英文模式零中文）；联合搜索命中自动展开并在清空后恢复原折叠态。
4. **`Archived` 归属（已定案，在 `261221` 演进定型）**：最终从 `Matters` 内升格为左栏底部独立顶层 `已归档 (N)` 保险箱，统一按最新倒序收纳已归档 Matters 与 Topics（折叠 `Matters` 仍可直接访问与搜索恢复），默认显示最近 20 条并可展开更早记录。

**产出的两张收口卡（工作区已实现，待合入前终检与归档）**：
- [261220-sidebar-multi-lens-and-role-collab.md](../../_archive/settled_issues/261220-sidebar-multi-lens-and-role-collab.md)：左栏三视角可折叠看板、`100cqh` 吸顶、拖拽分栏、多 Role 协作透视与只读预览 composer；
- [261221-reversible-archive-and-dual-recall.md](../../_archive/settled_issues/261221-reversible-archive-and-dual-recall.md)：可逆快速归档 + Undo 安全网、并行 `全部归档`、统一顶层 `已归档 (N)` 保险箱、堵住 `retiredSessionIds` 泄漏、`workspace/session-archived` 异步巩固与 `session_recall` 语义富化。
