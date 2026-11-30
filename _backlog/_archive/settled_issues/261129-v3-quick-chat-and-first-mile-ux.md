---
status: 已结
opened: 2026-11-29
---

# 推敲：V3 快速对话、首屏 Hero 与新会话流向体验收口

> 立卡：2026-11-29 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：implemented（[2026-11-29-v3-quick-chat-and-first-mile-ux.md](../../../notes/archived/feature/2026-11-29-v3-quick-chat-and-first-mile-ux.md)） ｜ 审查：agent（PASS，0 blockers） ｜ 可关闭：是 ｜ 结案：2026-11-29 ｜ 授权：2026-11-29 用户以 `/goal` 授权按推荐默认（Q1-A / Q2-A / Q3-A）落地

**问题与期望结果：** 2026-11-29 对 `v3/personal-agent` 分支做 `pnpm start` 真机 headless Chrome CDP 体验后，发现 V3 首屏与「快速对话」路径存在 **5 项真实体验断层**：① 点击左栏顶部「+ 新会话」掉入无主理人身份、无派单/记忆能力的游离裸会话且无返回入口；② Day-0 首屏左栏置顶主理人行显示「新会话」且无「首」头像，与上方「+ 新会话」按钮撞名；③ Hero 区「身份卡 + 3 个快速起步胶囊」受原生 `.heroOptions { margin-left: auto }` 影响在换行后整体偏右留白 187px 且文案被截断；④ 点击起步胶囊仅静默覆写草稿、既不聚焦也不发送，且硬编码假设性文案（「整理桌台新文件」「现金流与毛利率」）；⑤ 输入框显示 `High` 推理档而后台默认覆写为 `low`，且 Hero 空白态右上角缺少 `幕僚室` 入口。期望在不修改 `vendor/dsh/` 的前提下，把「开机即聊 / 一键快问 / 误点新会话有路可回 / 1v1 专席不迷路」整条前台快速对话链路修顺。（注：并行 Agent 负责的 `BUG-090`–`BUG-093` 已合入 `c76c91d` 并归档于 `_backlog/_archive/fixed_bugs/`，本卡基于最新基线完成剩余 Hero 快速对话与游离新会话引导。）

**当前情况：** 切片 U1 已基于 `c76c91d` 基线落地（提交 `c4a8fc3`、`4a249de`），客户端总行数控制在 **998 / 1,000 行**，完成无头 Chrome CDP 真机复验与独立只读盲审复核（`PASS, 0 blockers`），正式实现笔记已沉淀至 [2026-11-29-v3-quick-chat-and-first-mile-ux.md](../../../notes/archived/feature/2026-11-29-v3-quick-chat-and-first-mile-ux.md)，本卡结案归档。

**未决问题：** 无（Q1-A / Q2-A / Q3-A 全部按授权落地并实跑验收通过）。

**下一步：** 已结案归档。

---

## 已知与未决

### 已知事实（2026-11-29 真机 CDP 与源码核验）

| # | 现象（实机截图 + DOM 证据） | 源码根因（零猜测） | 严重度 |
|---|---|---|---|
| **F1** | **左栏顶部大按钮「+ 新会话」变成无主裸会话**：点击后 `hasHeroSeat=false`、`hasHeroWrap=false`、`hasHeaderUtil=false`，主理人身份、起步胶囊、返回入口全消失；若在此直接开聊，用户落入 `anonymousSeatForPreset`（`canDispatch: false`，无 `cabinet_ask`，无 `remember_preference`） | [service.ts](../../../packages/dsh-smart-assistant/src/host/service.ts#L60-L74) 对未绑定席位会话合成只读匿名席；[sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L71) 在 `seat === undefined` 时直接 `return null`，不对游离新会话给出任何说明或返回主理人入口 | **P1 · 核心心智断层** |
| **F2** | **Day-0 左栏唯一置顶行显示「新会话」且无蓝底「首」徽标**：首屏 `leadingEls=[]`，左栏置顶行与上方 `+ 新会话` 重名；幕僚室点「财务与数据官 · 1v1 直连」后，左栏也看不到财务官行，仍只见一行未选中的「新会话」 | `vendor/dsh` `ui-workspace` `Rows.tsx` L49 & L633 原生约定：只要 `row.blank === true`（0 条消息），强制显示 `新会话` 并跳过 `sidebar.session.row.leading`（发首条消息后即恢复「首 · 私人主理人」）。因严守不改 `vendor/dsh` 铁律，只能通过主画面引导或文案明确区分 | **P1 · 首屏认知混淆** |
| **F3** | **Hero 快速对话区整体偏右 187px 且说明文字截断**：第二行「`首 私人主理人 · 随时开聊，重活自动交后台专席并行…` + 3 个胶囊」左边空出 187.4px，`.dsha-hero-role` 被 `max-width:200px` 截断（`scrollWidth=205 > clientWidth=200`）；1v1 财务官介绍同样截断；静态身份芯片与可点快捷按钮混排在同一直线 | `vendor/dsh` `ConversationRoot.module.css` L578 `.heroOptions { margin-left: auto }`；[theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 未重置折行后的 `margin-left: 0; width: 100%` 且对 `.dsha-hero-role` 设了过紧上限，也未把身份条与快捷起步胶囊分行分层 | **P1 · 视觉与层级缺陷** |
| **F4** | **Hero 起步胶囊点击后不发、不聚焦、还静默覆写草稿、文案硬编码**：点「先熟悉一下」后 `activeTag="DIV"`、`activeIsTextarea=false`（按回车无法发出，必须再去点发送箭头）；二次点另一胶囊直接清空原草稿；`inbox/` 为空时仍常驻「整理桌台新文件」；「记住我的偏好」硬塞「现金流与毛利率」易误写假偏好进 `USER.md` | [sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L59-L85) 仅调用 `inputActions.setDraft(...)` 而未聚焦或调用原生 `inputActions.submit()`（已查实 `vendor/dsh` `ui-conversation/contract/input.ts` L276 公开导出 `submit()`）；胶囊文案全静态写死，未结合 `inboxArrivals` 与用户真实状态动态组装 | **P1 · 快速对话核心摩擦** |
| **F5** | **次级一致性与收口项**：① Hero 输入框右下角显示 `High`，而 Host S2 在 `agent/request` 悄悄降为 `low`（所见与所用不符）；② 空白 Hero 态原生隐藏 `conversation.session.header.utilities`，右上角无 `幕僚室` 胶囊；③ 幕僚室「私人主理人」卡片 5 按钮折行掉出孤立 `停用` 按钮（且主入口不宜直接停用）；④ 工作区尚有 4 张已定性未修的快速交互 BUG（[BUG-090](../fixed_bugs/BUG-090-ambient-dock-memory-slice-splits-surrogate-emoji.md) Emoji 截断乱码、[BUG-091](../fixed_bugs/BUG-091-ambient-dock-action-error-silent-in-chat-view.md) Dock 报错静默、[BUG-092](../fixed_bugs/BUG-092-seat-direct-open-double-click-race.md) 1v1 双击竞态、[BUG-093](../fixed_bugs/BUG-093-ambient-dock-overflow-squeezes-stats-and-hides-counts.md) Dock 挤扁统计条与隐藏多待办计数） | 分别见 [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts)、[cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L92-L106) 及对应 BUG 卡 | **P1–P2** |
| **F6** | **客户端行数红线触顶**：当前 `packages/dsh-smart-assistant/src/client/**/*.ts` 总计 **997 行**（`v2-bundle.spec.ts` 与 Gate 7 机械锁 `< 1,000` 行，仅余 2 行） | 触及 [V3 总计划](261128-v3-personal-agent-progressive-cabinet-plan.md) 停点协议（需先瘦身/下沉逻辑，或请用户审批是否调整预算） | **架构红线约束** |

### 未决问题（待用户拍板）

1. **Q1 · 点击 Hero 快速起步胶囊后的交互动作**：
   - **推荐（A）· 分类型智能触发**：「先熟悉一下」等无须改字的开场胶囊**一键直发**（`setDraft` + `submit()`）；「记住我的偏好」等需要用户补充个性化内容的模板胶囊**填入草稿 + 自动聚焦输入框并把光标放到末尾**，且当输入框已有非空草稿时**不静默覆盖**（需清空或追加提示）；「整理桌台新文件」仅在 `inbox/` 真有文件时出现，否则换为更通用的「帮我查一个问题并整理要点」（体验异步外联调研）或「帮我建一个每周提醒」（体验日程节律）。
   - **备选（B）· 全部填入草稿 + 聚焦输入框**（绝不自动发，零误触消耗 token，但比直发多按一次回车）。
2. **Q2 · 用户误点左栏「+ 新会话」（未绑定席位的游离会话）时的体验策略**：
   - **推荐（A）· Hero 温和识别 + 一键回主理人**：对未绑定席位的空白新会话，在 `conversation.hero.options` 渲染极轻一条提示：`临时自由对话（不关联主理人长期记忆与幕僚委派）` + 按钮 `[← 回到私人主理人]`，让用户清楚知道“临时聊”与“私人主理人”的区别且一键可回；不劫持原生 `+ 新会话` 能力，保留用户开临时一次性会话的自由。
   - **备选（B）· 允许游离 `cabinet-general` 会话也默认共享主理人派单/记忆能力**：扩大匿名会话权限（可能破坏「1 席 = 1 长期记忆根会话」心智，且会模糊主理人单入口定位）。
3. **Q3 · 客户端 `< 1,000` 行预算红线处理**：
   - **推荐（A）· 死守 `< 1,000` 行**：把静态文案字典/起步建议配置下沉到 Host `/api/cabinet.state`（如返回 `heroStarters`）+ 精简 `cabinet-panel.ts` / `reader-model.ts` 冗余表达，把本次 UX 修复 + `BUG-090`~`BUG-093` 全部控制在 `< 1,000` 行内。
   - **备选（B）· 审批上调客户端预算至 `1,150` 行**：保持代码可读性，不做极限压行（需同步更新 Gate 7 与 `v2-bundle.spec.ts`）。

---

## 方案与取舍

按上述推荐方案（Q1-A + Q2-A + Q3-A），分 2 个轻量垂直切片推进（零改 `vendor/dsh/`）：

- **切片 U1 · Hero 快速对话布局、游离新会话引导与起步胶囊重构**：
  1. 在 [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 修正 `[class*="heroOptions"]:has(.dsha-hero-wrap)`：`margin-left: 0; width: 100%; flex: 1 0 100%;` 使其在换行后**与上方工作区行左对齐**，彻底消灭右侧孤岛；将 `.dsha-hero-wrap` 分为上下紧凑两排（第一排：主理人身份牌完整不截断 + 轻巧 `幕僚室 · N` 快捷入口；第二排：3 个快速起步胶囊，视觉与身份牌清晰分层）；
  2. 在 [sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 重构 `createHeroSeatChip`：
     - 主理人空白态：按动态上下文渲染起步胶囊（如「先熟悉一下」直发或按 Q1 定案；偏好模板自动聚焦 textarea 且不静默覆盖已有用户输入；`inbox` 胶囊仅在真有文件时呈现）；
     - 游离未绑定新会话（点击左栏 `+ 新会话` 进入时）：渲染「临时对话 · 不联动后台幕僚与长期记忆」+ `[← 回到私人主理人]`，不再一片空白让人迷路；
     - 1v1 隔离专席空白态：保留完整专席简介（放宽截断）+ `[← 返回私人主理人]` + 1–2 个贴合该档位的快捷起步提示；
  3. 同步收口幕僚室卡片细节（[cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)）：主入口席位隐藏「停用」按钮（避免误停主理人，同时顺带消除 5 按钮折行孤立问题）；
  4. 推理档显示一致性评估：核查是否在 `cabinet-roster` 初始化主理人会话时把会话默认 `reasoningEffort` 元数据同步设好（避免 UI 显示 `High` 而底层悄悄跑 `low` 的割裂）。
- **切片 U2 · 合并收口 `BUG-090`–`BUG-093` 并守住 `<1,000` 行红线**：
  1. 一次修齐 [BUG-090](../fixed_bugs/BUG-090-ambient-dock-memory-slice-splits-surrogate-emoji.md)（按 Unicode 码点切片防 Emoji 乱码）、[BUG-091](../fixed_bugs/BUG-091-ambient-dock-action-error-silent-in-chat-view.md)（Dock 内联可关闭错误胶囊）、[BUG-092](../fixed_bugs/BUG-092-seat-direct-open-double-click-race.md)（1v1 直连同步重入锁与忙态）、[BUG-093](../fixed_bugs/BUG-093-ambient-dock-overflow-squeezes-stats-and-hides-counts.md)（Dock 单行省略防挤扁统计条 + 多条待办 `(+N)` 计数）；
  2. 同步提交工作区已有的 `sidebar-slots.ts` / `theme.ts` / `cabinet-ui-slots.spec.ts` 改进并跑完单测 + 真机 CDP 截图复验。

---

## 验收标准

| 维度 | 验证命令 / 手段 | 通过判据 |
|---|---|---|
| Hero 排版与视觉 | `pnpm start --fresh` + CDP 1440×900 & 1100×800 截图与 DOM 测量 | `.dsha-hero-wrap` 与上方工作区行左边缘对齐（差值 `<= 4px`）；主理人身份说明无截断（`scrollWidth <= clientWidth`）；身份牌与起步胶囊分行清晰；主理人卡片按钮单行不孤立折行 |
| 快速对话交互 | `pnpm test tests/client/cabinet-ui-slots.spec.ts` + 真机 CDP 点击 | 按 Q1 定案验证一键直发或填草稿自动聚焦 `textarea`（`document.activeElement === textarea`）；输入框已有非空草稿时误点胶囊不静默丢失；无 inbox 文件时不显示误导性 inbox 胶囊 |
| 游离「+ 新会话」引导 | 真机 CDP 点击左栏 `+ 新会话` 按钮 | 新会话 Hero 明确提示为临时对话并提供 `[← 回到私人主理人]`，一键切回唯一主理人会话 |
| BUG-090–093 回归 | `pnpm test tests/client/cabinet-ui-slots.spec.ts` + CDP 断网/多待办/Emoji/双击压测 | 0 孤立代理乱码、Dock 失败即时弹可关闭报错、1v1 双击仅 1 次请求、多待办显 `(+N)` 且原生统计条不被挤扁 |
| 门禁与红线 | `wc -l packages/dsh-smart-assistant/src/client/**/*.ts` + `pnpm check` | 客户端总行数符合拍板红线（默认 `< 1,000`）；`pnpm check` 全绿；浏览器 `consoleProblems=0`、`exceptions=0`；`vendor/dsh` 0 改动 |

---

## 关闭条件

- 用户完成 Q1–Q3 拍板并授权实施，切片 U1–U2 及 `BUG-090`–`BUG-093` 全部落地并通过真机 CDP 复验与 `pnpm check`；
- 关联 4 张 BUG 卡翻 `已修` 归档，本卡补齐验收证据与 `审查：`，产出/同步决策 Note 后翻 `status: 已结` / `可关闭：是` 并归档进 `_backlog/_archive/settled_issues/`。

## 落地证据（2026-11-29 结案）

- **代码提交**：`c76c91d`（并行收口 `BUG-090`–`BUG-093` 并归档至 `_backlog/_archive/fixed_bugs/`）、`c4a8fc3`（左对齐两排 Hero、一键直发/模板预填聚焦+草稿保护、游离 `+ 新会话` 引导与主理人卡片隐藏停用）、`4a249de`（收紧 DOM 草稿回退防误伤）。
- **红线与单测**：`packages/dsh-smart-assistant/src/client/**/*.ts` 总计 **998 / 1,000 行**（Gate 7 与 `v2-bundle.spec.ts` 全绿），`vendor/dsh` 0 改动；`tests/client/cabinet-ui-slots.spec.ts` **11/11** 全过；`pnpm check`（17/17 门禁 + 91/91 测试）、`pnpm export-dist`（14/14）与 `pnpm release-smoke` 全绿。
- **真机 CDP 复验**：Day-0 左对齐 `0px` 偏差、`roleTruncated=false`、`twoRowsSeparated=true`；`设定我的偏好` 自动聚焦 `[contenteditable="true"]` 且无假偏好文案、自定义草稿保护生效；`先熟悉一下` 一键直发点亮左栏蓝底 `首 私人主理人` 与 `Low` 档；`+ 新会话` 清晰展示临时对话引导与一键回主理人；主理人卡片单行无停用按钮；全程 `consoleProblems=0`、`exceptions=0`。
- **独立盲审与正式笔记**：独立只读盲审复核裁决 **PASS (0 blockers)**；正式笔记见 [2026-11-29-v3-quick-chat-and-first-mile-ux.md](../../../notes/archived/feature/2026-11-29-v3-quick-chat-and-first-mile-ux.md)。
