# V3 快速对话、首屏 Hero 与游离「+ 新会话」体验收口

日期：2026-11-29 · 状态：**implemented**（完整真机体验审计、验收标准与落地台账已归档于 [261129-v3-quick-chat-and-first-mile-ux.md](../../_backlog/_archive/settled_issues/261129-v3-quick-chat-and-first-mile-ux.md)）
已归档：2026-11-30（该 V3 首屏起步胶囊与 `<1,000` 行过渡收口已被 V3.5/V4/V5 完整取代，不再承载现行决策约束）

## 问题与动机

对 `v3/personal-agent` 做真机 `pnpm start` 无头 Chrome CDP 首屏体验后，暴露出前台「快速对话」路径的 5 处真实摩擦（均在不修改 `vendor/dsh/` 且严守客户端 `< 1,000` 行红线的前提下定位）：

1. **Hero 视觉偏右与身份截断**：受原生 `ConversationRoot.module.css` `.heroOptions { margin-left: auto }` 影响，Hero 身份与快捷胶囊换行后相对上方工作区行整体右偏 `187.4px`，且 `.dsha-hero-role` 被 `max-width: 200px` 截断，1v1 专席简介同样截断；
2. **起步胶囊不发、不聚焦、静默覆写草稿且文案硬编码**：旧实现仅调用 `setDraft(...)`，点击「先熟悉一下」后既不发送也不聚焦 `[contenteditable="true"]` 输入框，且在 `inbox/` 为空时仍常驻「整理桌台新文件」、在偏好模板里硬塞假设性财务偏好（「现金流与毛利率」）；
3. **点击左栏「+ 新会话」掉入无引导裸会话**：原生 `+ 新会话` 打开未绑定席位的自由会话后，Hero 区域完全空白，用户既不知道该会话不联动长期记忆与后台幕僚，也没有返回唯一私人主理人的快捷按钮；
4. **空白 Hero 态入口缺失与主理人卡片孤立按钮**：空白态原生隐藏 header utilities 导致右上角无 `幕僚室` 入口；幕僚室内私人主理人卡片 5 按钮折行掉出孤立 `停用` 按钮且主入口不宜误停用；
5. **客户端并行 Bug 收口**：同期已有 `BUG-090`–`BUG-093`（提交 `c76c91d`）修齐 Ambient Dock Emoji 代理对截断、Dock 报错静默、1v1 双击竞态与统计条挤压问题，本次改动严格基于该最新基线叠加，零覆盖冲突。

## 已落地决定（Q1-A + Q2-A + Q3-A · 死守 `< 1,000` 行）

1. **左对齐两排 Hero 层次**（[theme.ts](../../packages/dsh-smart-assistant/src/client/chrome/theme.ts)）：
   - 通过 `[class*="heroOptions"]:has(.dsha-hero-wrap)` 设定 `flex: 1 0 100%; width: 100%; margin-left: 0;`，使折行后的 Hero 区与上方工作区行精确左对齐（`0px` 偏差）；
   - 将 `.dsha-hero-wrap` 拆分为上下两排（`.dsha-hero-row`）：第一排展示完整不截断的身份牌（`.dsha-hero-role` 放宽至 `min(480px, 100%)`）+ 右侧轻量 `幕僚室 · N 专席`（含告警红点）；第二排展示 3 个快速起步胶囊，主行动采用 `.dsha-hero-starter.pri` 视觉区分。
2. **分类型起步胶囊与草稿保护**（[sidebar-slots.ts](../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts)）：
   - **一键直发**：点击 `先熟悉一下`（以及 `inbox/` 真有新文件时动态出现的 `📥 <fileName>`）调用原生 `inputActions.setDraft(...)` + `queueMicrotask(() => inputActions.submit?.())`，即刻发出开场白离开空白 Hero 并点亮原生侧栏蓝底 `首 私人主理人`；
   - **模板预填 + 自动聚焦末尾**：点击 `设定我的偏好`（填入干净前缀 `记住我的沟通偏好：`，去除假财务偏好）或 `inbox/` 为空时的 `帮我查个问题`（`帮我调研一下：`），预填草稿后自动聚焦原生 `[contenteditable="true"]` 并将光标置尾，可直接续写回车；
   - **已有用户输入保护**：通过原生 `props.useInput(s => s.draft)` 读取当前草稿（仅在无 `useInput` 时才回退 DOM，且优先查 `[contenteditable="true"]`），若存在非预置自定义草稿，点击胶囊仅聚焦输入框而绝不静默覆盖。
3. **游离「+ 新会话」温和识别与主理人卡片收口**（[sidebar-slots.ts](../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) · [cabinet-panel.ts](../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)）：
   - 对点击左栏 `+ 新会话` 进入的未绑定会话，在 Hero 渲染柔和提示 `临时自由对话 · 不联动长期记忆与后台幕僚` + `← 回到私人主理人` + `幕僚室 · N 专席`，保留自由临时聊能力且一键可回；
   - 1v1 专席空白态完整展示专席职责 + `← 返回私人主理人` + `幕僚室`；
   - 幕僚室私人主理人卡片隐藏 `停用` 按钮（仅在 YAML 已被手动停用时保留 `启用` 恢复入口），所有操作按钮收口为整齐单行。

## 客户端预算与最终验收证据（2026-11-29 · 提交 `c4a8fc3` · `4a249de`）

- **客户端红线**：`packages/dsh-smart-assistant/src/client/**/*.ts` 总计 **998 行**（严格 `< 1,000` 行，Gate 7 与 `tests/composition/v2-bundle.spec.ts` 全绿），`vendor/dsh` 0 改动；
- **单测回归**：`tests/client/cabinet-ui-slots.spec.ts` **11/11** 全通过（覆盖 Hero 直发、预填聚焦、自定义草稿保护、动态 inbox 替换、游离 `+ 新会话` 引导与一键回主理人、主理人卡片隐藏停用及 BUG-090–093 回归）；
- **无头 Chrome CDP 真机实测（1440×900，0 控制台错误 / 0 异常）**：
  - Day-0 首屏：`wsLeft=473px` vs `wrapLeft=473px`（`leftAlignDeltaPx=0`），`roleTruncated=false`，`twoRowsSeparated=true`，`hasHeroCabBtn=true`；
  - 模板预填与草稿保护：点 `设定我的偏好` 后焦点落入 `[contenteditable="true"]` 且内容为 `记住我的沟通偏好：`（`hasFakeCashflow=false`）；输入自定义草稿后再点胶囊零覆盖；
  - 一键直发与游离新会话端到端：点 `先熟悉一下` 即刻发出并点亮左栏蓝底 `首 私人主理人`、输入框切至 `Low`；随后点 `+ 新会话` 正确展示 `临时自由对话 · 不联动长期记忆与后台幕僚` 与 `← 回到私人主理人`，点击后一键切回主理人；
  - 幕僚室与 1v1：主理人卡片按钮单行排布且无 `停用` 按钮；1v1 财务官 Hero `roleTruncated=false` 且含返回与幕僚室按钮；
- **全仓门禁与独立复审**：`pnpm check`（17/17 门禁 + 91/91 测试）、`pnpm export-dist`（14/14）与 `pnpm release-smoke` 全绿；独立盲审复核裁决 **PASS (0 blockers)**。
