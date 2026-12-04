# Agent Note: 同屏双聊天框右抽屉、树状/零列表左栏与脱离 DSH 原生机制的自造 UI 壳

Status: rejected — 同屏双聊天框在 13–15 寸屏挤压且抢占右栏溯源/幕僚透视位，自造拍板/窄屏/幕僚/文件卡/归档壳与 `ctx.locale` 私有篡改均在 DSH 原生机制外重复造轮子并制造长期升级债

## Problem

在将桌面私人幕僚台从传统 DSH 扁平会话列表升级为面向非技术管理者的「无痛私人幕僚台」时，开发者很容易沿着两条极具诱惑力的直觉路径设计客户端交互：
1. **空间布局直觉**：为了不让用户「切页面」，把专事对话塞进右侧抽屉与左侧主理人同屏并排（双聊天框），或把左栏改成树状父子连线 / 彻底取消左栏改放顶部横向胶囊；
2. **交互组件直觉**：为了给管理者提供「可点选芯片拍板」「窄屏开右栏自动收左栏」「事项顶栏幕僚下拉」「交付文件卡」「归档撤销条」或替换空白 Hero 文案，直接在 `packages/dsh-smart-assistant/src/client/` 中新增自定义数据结构与 React 组件，或运行时篡改 `ctx.locale` 内部字典 / 用 CSS `::before` 伪元素覆写文案。

两条路径在首次讨论时都显得「直观且省事」，但经实机原型对比与 `vendor/dsh` 源码核验均已被明确否决。

## Proposal

（被否决的方案原样保留。）包含两类共四套被否决设计：
1. **方案 A（v1 初版：中栏主对话 + 右侧子对话抽屉）**：同屏保留两个输入框与两套对话流，立项时自动弹开右抽屉；
2. **方案 A+ 早期自造版（5 处平行 UI 壳）**：扩展 `MatterPendingItem.options` 在 `input.dock` 自画芯片拍板框架、自写视口 `< 1160px` 监听器操控 `ctx.layout`、自画事项顶栏幕僚胶囊与下拉菜单、维护独立交付文件卡与预览桥、自建归档运行中保护弹窗与撤销 Toast；
3. **方案 B（左栏树状父子连线）与方案 C（零列表顶部横向胶囊台）**；
4. **空白 Hero 替换的两种捷径**：纯 CSS 隐藏原生文本并用 `::before` 伪元素盖字（方案 B），或运行时篡改 `ctx.locale` 私有字典 / 调 `ctx.locale.addLanguage` 伪造第三门语言（方案 C）。

## 否决理由与一手证据

1. **双聊天框右抽屉（方案 A v1）在真实桌面视口结构性失败**：13–15 寸笔记本（1280px–1440px）下同屏双对话流 + 双输入框严重挤压阅读宽度；右栏被第二聊天框占据后，与高管最依赖的右栏交付溯源阅读器（`SourceLinkedReader`）及原生幕僚分栏透视（`subagentchat`）正面冲突；立项自动弹抽屉惊吓非技术用户；同时暴露多处重复橙灯告警与 Agent 黑话。
2. **5 处自造 UI 壳均在 `vendor/dsh` 已有原生能力外重复造轮子**（经 `vendor/dsh` 一手源码核实）：
   - 拍板芯片已有 `tool-ask-user` + `ui-user-questions`（`QuestionComposer.tsx` 原生支持选项芯片、`(推荐)` 预高亮、行内自定义、多题切换、跨刷新投影与侧栏 `pendingInteraction` 联动）；
   - 窄屏开右栏自动收左栏已由 `ui-layout/AppFrame.tsx` 原生实现；
   - 幕僚过程透视已由 `ui-subagent/SubagentHeaderLineage.tsx` 原生在 `conversation.session.header.actions` 提供 `SubagentCatalogAction` 与右栏分栏 `subagentchat`；
   - 文件交付与预览已由 `ui-deliverables`（`present` + `PresentedFileCard` + `deliverables.file.actions`）原生提供；
   - 归档运行中保护、撤销 Toast 与基础控件已由 `ui-workspace.archiveSession` 与 `@deepseek-ai/dsh-client-ui-primitives` 原生提供。
   自造这 5 套壳不仅多写 60%+ 客户端代码（直接逼爆 Gate 7b 3,000 行硬预算），还会丢失深浅主题、快捷键、IME、无障碍与上游迭代红利。
3. **树状连线（方案 B）与零列表顶部胶囊（方案 C）扫读效率劣于行动分桶**：树状结构在多事项并发时难以一眼看出「哪几件事卡在我这里」；顶部横向胶囊在活跃事项 ≥ 4 件时立即折叠溢出、无法回溯。
4. **`ctx.locale` 篡改与 CSS 伪元素替字违背原生契约**：`LocaleRuntime.register` 对同 `(ns, locale)` 硬拒重复注册，`addLanguage` 会污染「设置 → 语言」菜单，改私有字段依赖未公开实现与激活时序且置空 `hero.preview` 会残留空药丸边框；CSS `::before` 伪元素会让底层 DOM `textContent` 与无障碍树残留「探索未至之境 / 预览版」且无法复制。

## Alternatives considered

- **DSH-Native-First 终版（仅保留一处 ~180 行 `sidebar.workspaces` `priority: -10` 薄壳行动看板 + 主画布纯白/暖纸双境 + 5 项全吃原生机制）**——**采纳**。左栏聚焦「私人主理人永驻大锚点 + 等你拍板 / 办理中 / 已交卷 / 已归档」行动分桶，卸载/HMR 自动无损回退原生 `WorkspaceBrowser`；其余拍板、布局、幕僚透视、交付与归档全部复用原生组件；空白 Hero 借已占用的 `conversation.hero.brand.mark` 输出真 React 标题 DOM 并用结构锚点 CSS 隐藏同级 `titleGroup`（现行契约见 [`docs/contracts/product.md`](../../../docs/contracts/product.md)，决策正本见 [面向普通用户的桌面私人助理 UX 与原生槽位布局](../../implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)）。

## 重启条件

1. **双栏对话视图**：仅当 16 寸以上宽屏多事项并排对照成为明确高频用户诉求，且存在不与右栏 `SourceLinkedReader` / `subagentchat` 冲突的原生多面板方案时再重议；
2. **自定义拍板/布局/幕僚/归档组件**：仅当未来升级 `vendor/dsh` 钉位后，上游移除了对应的原生机制（`ui-user-questions` / `ui-layout` / `ui-subagent` / `ui-deliverables` / `ui-workspace`）或出现本仓适配层无法通过原生 slot/projection 满足的硬缺口时再重议；
3. **Hero 文案替换方式**：若未来 `vendor/dsh` 在 `EmptyHero.tsx` 开放了官方 `conversation.hero.brand.name` `single` 槽位，应迁移至官方槽位并退役结构锚点隐藏规则（仍绝不篡改 `ctx.locale` 私有字段）。

## Consequences

客户端得以在 Gate 7b 3,000 行预算内保持极薄可维护，自动继承 DSH 原生深浅主题、快捷键、归档撤销与运行中保护；代价是每次新增桌面 UI 需求前必须先核查 `vendor/dsh` 现有原生插件与槽位能力，克制「随手写一套自定义组件」的冲动。
