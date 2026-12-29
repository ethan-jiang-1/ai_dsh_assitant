---
topic: 全表面 UI/UX 缺陷实证台账、体验差距与门禁棘轮方案
intent: 汇总两轮共 116 屏隔离扫描确认的 40 项 UI/UX 问题（含截图/遥测/精确行号）、排除项与防复发门禁升级方案
---

# 全表面 UI/UX 实证台账与打磨方案（两轮终版）

## 总览矩阵

| 层级 | UI / 功能 / CSS / A11y / i18n | UX / 体验 / 信息架构 | 合计 |
|---|---|---|---|
| **P0** | 0 | 0 | **0** |
| **P1** | 13 | 0 | **13** |
| **P2** | 21 | 0 | **21** |
| **UX 打磨** | 0 | 6 | **6** |
| **合计** | **34** | **6** | **40** |

> 证据标注：`[实拍]` 截图目视确认 · `[遥测]` DOM/computed-style/ARIA JSON 实测 · `[源码]` 代码精确行号确认。全部路径均为仓内相对路径。

---

## 一、P1 低级 / 阻断 / 契约 / 响应式破版错误（13 项，Wave 1 优先止血）

| ID | 类别 | 表面 | 问题与证据 | 精确位置 | 建议修法 |
|---|---|---|---|---|---|
| **F-01** | UI/文案 | 我的幕僚 · 轮转/启停确认窗 | `[实拍][遥测]` 共享 `confirmDlg` 把按钮写死为 **`继续编辑` / `放弃修改`**（EN: `Keep editing` / `Discard`）。实测点击「为席开启新篇章？」「停用该席位？」均弹出 `["继续编辑", "放弃修改"]`，必须点 **“放弃修改”** 才能确认轮转或停用席位。见 [11-r2-rotate-modal-wrong-cta.png](assets/11-r2-rotate-modal-wrong-cta.png) · [12-r2-disable-modal-wrong-cta.png](assets/12-r2-disable-modal-wrong-cta.png) | `packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx:470-480` · `packages/dsh-smart-assistant/src/client/panels/cabinet-tabs/seats-tab.tsx:120-161` | 给 `confirmDlg` 增加 `confirmLabel` / `cancelLabel` / `danger`，按动作渲染「取消 / 开启新篇章」「取消 / 停用席位」「取消 / 启用席位」 |
| **F-02** | UI/CSS | 记忆 · DREAM 子视图 | `[实拍][遥测]` 健康的「后台整理空闲」（亮/暗/EN）全部渲染为**琥珀色警告框**（亮 `rgba(245,158,11,0.1)` / `rgb(120,53,15)`；暗 `rgba(245,158,11,0.13)` / `rgb(251,191,36)`），因 `.cabNotice.info` 未定义。见 [01-dream-idle-amber.png](assets/01-dream-idle-amber.png) · [18-r2-en-dream-amber-and-plural.png](assets/18-r2-en-dream-amber-and-plural.png) | `packages/dsh-smart-assistant/src/client/panels/dream-tab.tsx:229,274` · `packages/dsh-smart-assistant/src/client/contract/shared.module.css:432-455` | 在 `shared.module.css` 补齐 `.cabNotice.info`（中性/淡蓝语义令牌，含暗色覆盖） |
| **F-03** | UI/布局 | 我的幕僚 · 安全与审批记录 | `[实拍][遥测]` 1440px 桌面下 **`时间` 与 `详情` 两列均被截断并永久出现横向滚动条**，因 `.auditTbl` 写死 `min-width: 1000px; table-layout: fixed;` 而外层限宽 `960px`；且中文模式下 `详情` 列全是原始英文。见 [02-audit-table-clipped-en-leak.png](assets/02-audit-table-clipped-en-leak.png) | `packages/dsh-smart-assistant/src/client/panels/panels.module.css:188-191` · `packages/dsh-smart-assistant/src/client/panels/cabinet-tabs/audit-tab.tsx` | 去掉 `min-width: 1000px` 改为自适应列宽与换行（窄屏再滚动）；补齐 `详情` 列中文化 |
| **F-04** | UI/CSS | 右栏 · 溯源阅读器页头 | `[实拍][源码]` 引用不存在的 `sharedStyles.cabBetween`（求值 `undefined`），导致 **`☆ 设为范例` 掉到第二行靠左**，破坏标题行两端对齐。见 [14-r2-reader-cabbetween-and-table-align.png](assets/14-r2-reader-cabbetween-and-table-align.png) | `packages/dsh-smart-assistant/src/client/reader/source-linked-reader.tsx:288` | 改为 `cls(sharedStyles.cabRow, sharedStyles.between)` |
| **F-05** | A11y | 右栏 · 溯源阅读器 | `[遥测][源码]` 标签页按钮 `id` 为 `${uid}-${testId}`，但 `tabpanel` 的 `aria-labelledby` 漏 `${uid}-` 前缀，实测 `A08` / `A10` / `A11` 均报悬空 ARIA 引用（`aria:3`） | `packages/dsh-smart-assistant/src/client/reader/source-linked-reader.tsx:110,324` | 同步补齐 `${uid}-` 前缀 |
| **F-06** | 功能/可信度 | 交付物核验与右栏导览 | `[实拍]` 同时含 `README.md` + `appendix.md` + 匹配 `README.md` 的 `verification.json` 的交付包，与纯 `README.md` 绿灯包并排对比时，前者被挑中 `appendix.md`（**「附录：敏感性测算」**）并**误降级为琥珀色 `幕僚自报`**，后者正常显示绿色 `已系统复算`。见 [15-r2-deliverable-appendix-vs-green.png](assets/15-r2-deliverable-appendix-vs-green.png) | `packages/dsh-smart-assistant/src/core/verify/reader.ts:151-153` · `packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts` | 优先匹配 `verification.json` 覆盖的文档（或 `README.md`），不盲选首个非 README `.md` |
| **F-07** | UI/响应式 | 移动端 `390×844` · 例行事务 | `[实拍]` 蓝色触发标签 `收到 inbox/dirty-q4.csv、q4-brief.md · 2026-12-30 00:29` **直接刺穿卡片右边框溢出**。见 [03-mobile-390-routines-overflow.png](assets/03-mobile-390-routines-overflow.png) | `packages/dsh-smart-assistant/src/client/panels/routines-panel.tsx:266` · `packages/dsh-smart-assistant/src/client/contract/shared.module.css` | 加 `max-width: 100%; min-width: 0; white-space: normal; overflow-wrap: anywhere` 或省略+`title` |
| **F-08** | UI/响应式 | 移动端 `390×844` · 我的幕僚 | `[实拍]` 状态徽章 **`• 在办 1 件事` 折两行（圆点独占一行）**，席位名折成孤字 **`调研与情报 / 官`、`财务与数据 / 官`**。见 [04-mobile-390-cabinet-badge-wrap.png](assets/04-mobile-390-cabinet-badge-wrap.png) | `packages/dsh-smart-assistant/src/client/panels/cabinet-tabs/seats-tab.tsx` · `packages/dsh-smart-assistant/src/client/panels/panels.module.css` | 徽章加 `white-space: nowrap; flex-shrink: 0;`，标题行 `flex-wrap: wrap` |
| **F-09** | UI/响应式 | `1024×768` · 右栏成果速览 | `[实拍]` 右栏宽度不足时 `.fileGrid` 仍保持 **2 列网格**，交付卡被压至约 130px（标题仅剩 `敏` 一字）。原因：右栏容器未启用 `container-type: inline-size`，`@container (max-width: 900px)` 未命中。见 [05-vp-1024-crushed-right-guide.png](assets/05-vp-1024-crushed-right-guide.png) | `packages/dsh-smart-assistant/src/client/contract/shared.module.css:102-119` · `packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx` | 给右栏容器加 `container-type: inline-size`（或默认单列） |
| **F-10** | UI/外壳净化 | 对话输入坞 · 流式与完成后 | `[实拍][遥测]` 流式输出与空闲完成后底部均漏出 **`9000 tok/s 缓存命中 0%` / `18667 tok/s` / `Cache hit 0%`**（`A01`/`A01b`/`A02`/`A03` 均触发 `composer-perf-meter-leak`）。见 [08-composer-toks-leak-and-toast.png](assets/08-composer-toks-leak-and-toast.png) | `packages/dsh-smart-assistant/src/client/contract/theme-surface.css:104` · `packages/dsh-smart-assistant/patches/cabinet-core.patch.yml:342` | 补齐隐藏流式/空闲性能统计容器的选择器（或核实上游 `performanceUsage` 是否支持关闭） |
| **F-11** | i18n/功能 | 斜杠菜单 `/routine` · 中文模式 | `[实拍]` 输入 `/` 后 `routine` 命令无中文标题且描述为纯英文 **`List or run standing routines`**。见 [06-slash-menu-routine-en-leak.png](assets/06-slash-menu-routine-en-leak.png) | `packages/dsh-smart-assistant/src/roster.ts:44-45` · `packages/dsh-smart-assistant/src/client/conversation/composer-controls.tsx:361` | 在 `composer-controls.tsx` 的 `/routine` 装饰中同步覆盖双语 `label` 与 `description`（对齐 `/ask`） |
| **F-12** | UI/响应式 | 专席 1v1 · 英雄区顶部介绍条 | `[实拍][遥测]` `财务与数据官` 1v1 页打开右栏后（`A15`），蓝色徽标条 `财 财务与数据官 机密级 · 经营测算、利润/现金流/预算/ROI 建模、本地报表核对与确定性算术` **直接向右硬裁切溢出画布（无省略号、无折行）**。见 [13-r2-specialist-hero-clip-and-effort.png](assets/13-r2-specialist-hero-clip-and-effort.png) | `packages/dsh-smart-assistant/src/client/conversation/conversation.module.css:30-69` | 给 `.heroSeat` 补 `max-width: 100%; overflow: hidden;`，确保内部 `.heroRole` 正常触发省略号 |
| **F-13** | UI/外壳净化 | 专席 1v1 · 输入栏模型标签 | `[实拍]` 专席 1v1 底部模型选择器泄漏原生英文思考档 **`Replay Flash medium` / `Replay Flash high`**（因 `theme-surface.css:100` 只在存在 `dsha-input-depth-toggle` 的主场隐藏它）。见 [13-r2-specialist-hero-clip-and-effort.png](assets/13-r2-specialist-hero-clip-and-effort.png) | `packages/dsh-smart-assistant/src/client/contract/theme-surface.css:100` | 将隐藏范围扩展至全部专席/专事会话，或提供与主理人一致的中文化思考档显示 |

---

## 二、P2 视觉 / 功能 / CSS / A11y / i18n 缺陷（21 项，Wave 2 批量打磨）

| ID | 类别 | 表面 | 问题与证据 | 精确位置 | 建议修法 |
|---|---|---|---|---|---|
| **F-14** | UI/功能 | 左栏 · 搜索框 | `[实拍]` 搜索展开后右侧并列**两个 `×` 按钮**（浏览器原生 `type="search"` 蓝 `×` + 自定义关闭按钮）。见 [07-sidebar-search-double-x.png](assets/07-sidebar-search-double-x.png) | `packages/dsh-smart-assistant/src/client/board/action-board.tsx:605-630` · `board/board.module.css:308` | 隐藏 `::-webkit-search-cancel-button` 或改用 `type="text"` |
| **F-15** | UI/功能 | 我的幕僚 · 新增席位校验 | `[实拍][遥测]` 留空「职责简介」新建席位直接保存成功，并泄漏内部预设名 **`临时测试专席 (cabinet-general)`**。见 [09-seat-create-empty-role-preset-leak.png](assets/09-seat-create-empty-role-preset-leak.png) | `packages/dsh-smart-assistant/src/client/panels/cabinet-tabs/seat-form-card.tsx:204` · `packages/dsh-smart-assistant/src/core/roster/seat-state-kernel.ts:361` | 创建/编辑/克隆统一要求 `roleSummary` 非空；内核兜底不拼接 `(preset)` |
| **F-16** | UI/CSS | 专事 · 进展与成果 `ViewFooter` | `[源码]` `.viewFooter` 与 `::before` 写死 `var(--dsw-alias-bg-base)`，与暖纸专事境 `--dsha-matter-desk` 形成冷色断层条（待修复后在 `webui-ux-walk.ts` 补实拍） | `packages/dsh-smart-assistant/src/client/conversation/conversation.module.css:913,925` · `contract/theme-surface.css:40-43` | 专事态下覆盖 `.viewFooter` 背景为 `var(--dsha-matter-desk)` |
| **F-17** | UI/对比度 | 全局 Toast | `[实拍]` 深色 Toast 内 **`撤销全部` / `撤销`** 为深蓝字叠近黑底，对比度极低；长 Toast 截断且直接压在 `我的幕僚` 标题 / `例行事务` 副标题 / 打法描述上。见 [08-composer-toks-leak-and-toast.png](assets/08-composer-toks-leak-and-toast.png) | `packages/dsh-smart-assistant/src/client/contract/primitives.tsx:731-800` · `contract/primitives.module.css:132` | 提高深色 Toast 动作按钮对比度，缩短提示文案并避开页面头部标题区 |
| **F-18** | UI/业务逻辑 | 例行事务 · 承诺列表 | `[实拍]` **`已完成`** 承诺右侧仍渲染 `改口径 · 延期 1 天 · 作废 · 来源会话` | `packages/dsh-smart-assistant/src/client/contract/cards.tsx:764-771` | 已完成项隐藏 `延期 1 天` 与 `作废` |
| **F-19** | UI/可发现性 | 例行事务 · 报错例行卡 | `[实拍]` `lastStatus: 'error'` 点亮左栏 `例行` 橙色角标 `1`，但卡片内部无任何错误徽标，仅底部灰字 | `packages/dsh-smart-assistant/src/client/panels/routines-panel.tsx:250-290` | 增加显式错误徽标与左边框提示 |
| **F-20** | i18n/文案 | 对话流 · 例行触发消息 | `[实拍]` 用户气泡暴露原始英文前缀 **`[Routine: 收件箱自动分拣（模拟报错）]`** | `packages/dsh-smart-assistant/src/host/routine-coordinator.ts:798` | 展示层改为本地化徽标 |
| **F-21** | A11y | 我的幕僚 · 席位表单报错 | `[实拍][遥测]` 填非法目录 `relative/bad/path` 后，`aria-invalid="true"` **错挂在「显示名」上**（`displayInvalid: "true"`，`dirInvalid: null`），且报错条在页面最顶部滚出视口 | `packages/dsh-smart-assistant/src/client/panels/cabinet-tabs/seat-form-card.tsx:340,460` | 改为 `banner.field === 'display'` 判断，给 `dsha-seat-dir-path` 补 `aria-invalid` 与行内报错 |
| **F-22** | A11y | 左栏 · 悬空 `aria-controls` | `[遥测]` 63+ 屏报 `dsha-board-search` 悬空、48+ 屏报 `dsha-board-arch-list` 悬空；折叠 `matters`/`roles` 后升至 **`aria:4`** | `packages/dsh-smart-assistant/src/client/board/action-board.tsx:611,683,708,763,882` | 仅在目标节点挂载时输出 `aria-controls` 或用 `hidden` 保留 |
| **F-23** | A11y | 记忆/归因/错误横幅 | `[遥测][源码]` ① `growth-slots.tsx:124` textarea 缺 `aria-label`；② `growth-slots.tsx:220-237` 归因胶囊缺 `aria-pressed` 与选中态；③ `memory-hub-panel.tsx:904-917` 双透镜 `tablist` 缺 `aria-controls`/`tabpanel`；④ `routines-panel.tsx:161-164` 日程错缺 `role="alert"`；⑤ `[遥测]` `C01`–`C03` 记忆页检出 2 个无可读文本/标签的空 `button` | 见左列路径 | 逐项补全 ARIA 语义、标签与选中态样式 |
| **F-24** | UI/CSS | 记忆私有说明 & 兜底弹窗 | `[源码]` ① `memory-remembered-view.tsx:568` 引用未定义 `styles.mb6`；② `primitives.module.css:235-266` `.modalCard` 缺 `position: relative`，兜底模态窗关闭 `×` 飘到遮罩右上角 | 见左列路径 | 补间距或改用 `sharedStyles`；给 `.modalCard` 加 `position: relative` |
| **F-25** | UI/CSS | 我的幕僚 · 标题焦点框与文本域 | `[实拍]` 切到「角色设定」/「安全记录」时 `<h1>我的幕僚</h1>` 出现横跨 600px 巨大蓝框；`SOUL.md` 编辑框仅 5–6 行高 | `packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx:333` · `contract/shared.module.css:374` · `panels/cabinet-tabs/persona-tab.tsx:248` | `h1[tabIndex="-1"]:focus` 取消粗框；`persona-tab` textarea 提至 `min-height: 360px` 并支持 `Cmd/Ctrl+S` |
| **F-26** | i18n/文案 | 英文模式多处瑕疵与截断 | `[实拍][遥测]` ① `"1 conflicts"` 复数错；② `Manual run (Manual run) · Personal Assistant (done)` 重复；③ 副标题双标点 `。 · ` / `. · `（`D03`–`D15` 全部命中）；④ DREAM 英文 `Remembered -> Needs Decision.` 用 ASCII 箭头 `->`；⑤ 输入框占位截断 `Your call — leave blank to accept the recomm`；⑥ 兜底 `'专'`/`'幕'` 与 `'assistant'` 泄漏；⑦ `[cabinet_open_matter error] ...` 原始报错 | `panels/memory-hub-panel.tsx:729` · `contract/cards.tsx:192,344,362` · `panels/cabinet-panel.tsx:335-336` · `panels/dream-tab.tsx` · `conversation/composer-controls.tsx:276` · `conversation/matter-cards.tsx:330,477` · `panels/routines-panel.tsx:96` | 统一修正单复数、去重包裹、去双标点、改 `→`、缩短占位符、消除硬编码兜底 |
| **F-27** | UI/错误态 | 记忆 · 加载失败横幅 | `[实拍][遥测]` `C08` 实测红条字面显示 **`部分记忆内容读取失败，写入已锁定以防误清空：`**（冒号后空着，未渲染 `failedKeys`）。见 [16-r2-memory-load-error-dangling-colon.png](assets/16-r2-memory-load-error-dangling-colon.png) | `packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx:764-768` | 拼接本地化的 `failedKeys` 文件名列表 |
| **F-28** | UI/对比度 | 暗色按钮与徽章对比度 | `[源码]` ① `.uqChip.selected .uqRec` 写死 `rgba(255,255,255,0.22)`；② `.roleMiniBadge` / `.roleBadge` 写死 `color: #ffffff`（未用 `seatInk()`） | `conversation/conversation.module.css:600-602` · `board/board.module.css:769-770,924-925` | 改用语义对比色变量与 `seatInk(seat.color)` |
| **F-29** | UI/布局 | 交付卡 `☆ 设为范例` 脱离卡片 | `[实拍]` 右栏导览与进展视图中 `☆ 设为范例` 均悬浮在卡片边框外裸背景上。见 [05-vp-1024-crushed-right-guide.png](assets/05-vp-1024-crushed-right-guide.png) · [10-en-lobby-layout-and-leaks.png](assets/10-en-lobby-layout-and-leaks.png) | `packages/dsh-smart-assistant/src/client/contract/cards.tsx:873` | 移入卡片内部底部动作栏或右上角 |
| **F-30** | UI/对齐 | 阅读器 · 算术核验表头 | `[实拍]` `A10` / `A11` / `A12` 中 **`检查项` 左对齐，`结果` 居中偏左悬浮在空白上方，实际数值 `54,000 / 36,000 / 18,000` 却右对齐**。见 [14-r2-reader-cabbetween-and-table-align.png](assets/14-r2-reader-cabbetween-and-table-align.png) | `packages/dsh-smart-assistant/src/client/reader/source-linked-reader.tsx:228-229` · `reader/reader.module.css:146` | 给 `结果` 表头与单元格统一 `text-align: right`（`tabular-nums`） |
| **F-31** | UI/冗余 | 记忆 · 悬停行双编辑入口 | `[实拍]` 悬停「关于你」条目时（`C03`），右上角弹出无文字方形铅笔图标 button，紧挨其下又并列文字 **`改`** 按钮，同一行重复两个编辑入口 | `packages/dsh-smart-assistant/src/client/panels/memory-remembered-view.tsx` | 只保留一处清晰入口（并补齐 `aria-label`） |
| **F-32** | UI/术语 | 我的幕僚 · 编辑态暴露内部 ID | `[实拍]` 标题显示 **`编辑席位: research`**（而非「调研与情报官」）；知识库标签显示 **`协同规范 (内部/1)`** 分数暗语。见 [17-r2-dark-seat-edit-raw-id.png](assets/17-r2-dark-seat-edit-raw-id.png) | `packages/dsh-smart-assistant/src/client/panels/cabinet-tabs/seat-form-card.tsx:319,436` | 标题改用 `displayName`（ID 留高级区）；知识库改「协同规范 · 内部级 · 1 份」 |
| **F-33** | UI/格式 | 记忆 · 资料库检索片段脏前缀 | `[实拍]` `C06` 命中片段显示拼接行号与末尾空行 **`L2: L3: - A 档毛利率底线为 28%... L4: - ... L5:`** | `packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts:265` · `panels/memory-playbooks-view.tsx:208` | 去除空行并按多行渲染或只标主命中行号 |
| **F-34** | UI/一致性 | 例行卡底栏对齐 & 跨透镜 409 残留 & 口语文案 | `[实拍]` ① `D13` 未试跑例行卡 `Delete \| Run now` 靠右，已试跑卡却靠左；② `C04`/`C05` 切到「学会的打法与资料」后仍悬着「已有同主题条目」409 提示条；③ 文案含 `已记住到「关于你」`、`重活`、`协同交接轨`、`把活派过来`（且专名两侧多余空格） | `panels/routines-panel.tsx` · `panels/memory-hub-panel.tsx:423` · `conversation/session-views.tsx:43,398` · `conversation/sidebar-slots.tsx:587` | 统一例行卡底栏布局；409 提示限定在 `它记得的` 或切透镜收起；润色为书面行政中文 |

---

## 三、UX 与体验打磨差距（6 项，Wave 3）

| ID | 旅程 | 现状痛点 | 打磨建议（Before → After） |
|---|---|---|---|
| **U-01** | **披露箭头与桌台搬家引导** | `[实拍]` 3 处 `<details>`（`高级设置、席位人设与安全审计`、`高级安全与权限设置`、`Advanced: Custom routine ID`）全部缺少展开箭头（`▸`）；桌台搬家输入框没有标签与迁移影响说明。见 [17-r2-dark-seat-edit-raw-id.png](assets/17-r2-dark-seat-edit-raw-id.png) | 统一加旋转 chevron 图标；搬家输入补 `<label>`「当前工作台文件根」与说明 |
| **U-02** | **对话首屏降噪** | `[实拍]` 冲突、待确认记忆、能力建议同时出现时堆叠 3 条同色高饱和琥珀警告条 | 仅不可信冲突保留琥珀 warn，常规建议改中性/淡蓝；≥2 条支持折叠汇总胶囊 |
| **U-03** | **英雄区与进展卡排版** | `[实拍]` 右栏打开时 Hero 3 卡折成 **2+1 孤行**；`Active Matters` 头按钮时而同行时而换行；冲突 diff 露出开发者 **`markdown`** 代码头与复制按钮 | 英雄卡用容器查询自适应；进展卡统一按钮位置；冲突改简洁「旧约定 → 新约定」对比卡 |
| **U-04** | **移动端与窄轨收放** | `[实拍]` `720×450` / `390×844` 打开右栏整屏盖住对话只剩小图标；`390px` 原始文件 `原始文件（高 / 级）` 生硬换行；窄轨无「待拍板数量」数字角标；触屏端无悬停归档入口 | 移动端右栏补「← 返回对话」；短标题防折字；窄轨补角标数字；触屏端给常显轻入口 |
| **U-05** | **例行/搜索/阅读器一致性** | `[实拍][源码]` 例行无编辑入口且不能建 `schedule`；搜索态折叠按钮静默无效；左栏右键菜单槽位休眠不可达；阅读器加载期闪出 `幕僚自报` | 补例行编辑、搜索态统一禁用提示、清理或接入休眠菜单、加载期隐藏 `trust-warn` |
| **U-06** | **表单人机工学与浮层叠压** | `[实拍]` ① `D11` **「可咨询席位（逗号分隔）」要求管理者手输内部 ID**，且「允许跨席调度」复选框紧贴密级下拉框；② `C04` 打法导出无「一键复制」按钮；③ `B06` `/ask` 浮层半透覆盖在输入坞建议卡上方；④ `B04` 确认记忆建议后预期回执未留在 Dock 供「撤回」 | ① 改为勾选式多选列表并单独换行对齐复选框；② 导出框加复制按钮；③ 提高斜杠浮层不透明度与 `z-index`；④ 核查确认后 `applied` 回执展示条件 |

> **另记录上游现象**：`en` 模式下右栏默认导览页签标题 **`开始`** 实时切换语言后仍保持中文（来源：`vendor/dsh/packages/client/ui-sidebar-right/src/client/tabs/guide/definition.ts:25` 的 `title: () => t('tab.guide.title')` 未随实时切换重求值，按硬规则 1 不碰 `vendor/dsh`）。

---

## 四、已核实的既有设计 / 上游边界（请勿误修）

1. **Web 端搜索框显示 `Ctrl+Alt+K`**：有意为之（`packages/dsh-smart-assistant/src/client/contract/shortcut-hints.ts:20-24`）。
2. **输入栏占位符 `描述你想要构建的内容`** & **浏览器页签后缀 `DSH 本地构建`**：均已登记于 `_backlog/triggers.md`。
3. **Day-0 空态「预览版说明」与「开始使用」弹窗**：无 Key 时的 DSH 原生引导，插件不得伪造凭据或跳过。
4. **侧栏保留原生 `ui-sidebar` / 禁双聊天框抽屉**：严守 `docs/contracts/product.md` 与 `notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`。

---

## 五、防复发门禁棘轮建议（Wave 4）

| 逃逸类型 | 建议低成本棘轮 |
|---|---|
| `cabBetween` / `info` / `mb6` 未定义 CSS Module 键 | 在 `checks/gates/` 或 `pnpm typecheck` 增加 CSS Module 引用键存在性静态核查 |
| 弹窗错配按钮、空职责保存 `(cabinet-general)`、错误 `aria-invalid`、编辑态漏 `research` ID | 在 `webui-ux-walk.ts --dirty-seed` 覆盖席位 `...` 菜单、轮转/停用弹窗 CTA、非法目录 `aria-invalid`、空职责拦截、审计表零溢出 |
| `/routine` 英文泄漏、`1 conflicts`、`Manual run (Manual run)`、`。 · `、流式/空闲 `tok/s` 泄漏 | 扩展 `zh`/`en` 全容器纯度 + `/` 菜单双语检查，并在 `webui-frozen-journeys.ts` 断言回合中/完成后无 `tok/s` / `缓存命中` / `Cache hit` / `medium` 泄漏 |
| `390×844` 例行/幕僚破版、`1024×768` 右栏压垮、专席 `.heroSeat` 裁切、悬空 `aria-controls` | 扩展视口矩阵覆盖 Routines / Cabinet / Specialist 1v1 与右栏导览，并把悬空 `aria-controls`/`aria-labelledby` 纳入 `auditCurrentPage` 阻断项 |
