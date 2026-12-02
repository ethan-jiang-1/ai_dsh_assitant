---
status: 已修
severity: P1
opened: 2026-12-01
---

# BUG-129：输入框「快答 / 深想」与原生模型栏「`Low`」脱节打架，且暴露「`工作区内修改`」「`Custom`」「`描述你想要构建的内容`」等开发者文案

> 严重级别：P1（高频交互困惑级）｜发现：2026-12-01（端到端点击实测 + 截图核查）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
用户在聊天输入框下方点击「深想」后，右侧同一行的模型状态胶囊仍然稳稳显示 **`DeepSeek-V4.1-Flash 1017 Low`**；同时输入框左下角和空窗提示充斥着面向程序员的权限/编程术语（`工作区内修改`、`Custom`、`描述你想要构建的内容`），让非技术高管无所适从。

## 现象与现场证据

1. 实机点击实测 `runtime/tmp/ux-e2e-walk/03-lobby-deep-mode-composer.png`（`walk.mjs` step `02c-composer-after-deep`）：
   - 点击 `dsha-input-depth-deep`（「深想」）后，`深想` 按钮高亮，但同一输入栏右侧原生模型选择器依然显示 **`DeepSeek-V4.1-Flash 1017 Low v`**，两者给出截然相反的信号；
2. 实机截图 `17-specialist-research-blank.png`（调研与情报官空窗）：
   - 输入框占位文字赫然是 **`描述你想要构建的内容, / 调用指令, @ 文件或对话`**（典型写代码提示词，不是情报调研）；
   - 输入框左下角显示 **`工作区内修改 v`**，右下角显示 `High v`（且没有「快答 / 深想」切换）；
3. 实机截图 `27-matter-subagent-splitpane.png`（右栏透视财务专席）：
   - 右栏输入框左下角暴露未本地化的技术标签 **`Custom v`**。

## 根因（读码确认）

1. [composer-controls.ts:29-31](../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L29-L31) 的「快答 / 深想」仅调用 `store.setTurnIntent(activeSid, { depthMode })`，在后端 `agent/pre-step` 才临时覆写 `reasoningEffort`，前端既未同步原生模型控件的 effort 显示，也未隐藏/收口原生 effort 选择器；
2. `packages/dsh-smart-assistant/cordis.patch.yml` 保持了原生 `ui-permission-presets`（呈现「工作区内修改」/「Custom」）与空窗默认 placeholder，未面向高管幕僚场景做文案或控件精简。

## 复现

1. `pnpm start` 打开客厅主对话；
2. 点击输入框底部的「深想」按钮，观察同一行右侧的 `DeepSeek-V4.1-Flash 1017 Low v` 是否变化；
3. 打开「我的幕僚 → 调研与情报官 → 1v1 直连」，观察输入框占位文字与左下角权限胶囊；在专事里点「右栏透视专席」，观察右栏输入框左下角 `Custom v`。

## 修复方案（选定）

- **方案 A（统一单一深度入口 + 隐藏/替换开发者权限胶囊）（选定）**：点击「快答 / 深想」时同步调用宿主会话 effort 设置（或仅保留一套思考深度控件，避免左右打架）；在 `cordis.patch.yml` / 产品层评估收起面向开发者的 `ui-permission-presets` 胶囊并统一中文业务态占位文案。代价：需核实 `vendor/dsh` 客户端是否暴露 effort 同步接口与 `ui-permission-presets` 禁用后审批流不受影响（不可碰 `vendor/dsh/`）。
- **方案 B（仅做说明与视觉降噪）（未选，理由见下）**：保留原生 `Low / High` 胶囊，把「快答 / 深想」改为明确提示「本轮思考模式（发送时覆盖模型默认档）」，并在 `theme.ts` / 文档层解释边界。代价：同一行仍存在两处看似冲突的深度开关，用户仍需学习。

## 修好定义

1. 点「深想」后同一行的原生模型胶囊随之切到高思考档；点「快答」回到低档——同一屏不再出现两个相反的深度信号。
2. 原生控件仍是唯一的档位真相：本仓不再只写隐藏的 turn intent，而是调用 vendor 的 per-session 模型选择服务（可选依赖，缺失时退化为旧行为并提示，不静默）。
3. 开发者文案按上游限制处理：`ctx.locale.register` 对已注册 namespace 直接 `throw`，本仓无法覆盖「描述你想要构建的内容」等原生占位与「工作区内修改 / Custom」权限胶囊；登记 [`_backlog/triggers.md`](../../triggers.md) 上游反馈，权限胶囊保留（审批入口不可隐身）。
4. 测试：客户端 spec 用假 `modelDirectories` 断言「深想 → select(high)、快答 → select(low)」，并经由真实 `registerComposerControls` 注入路径。

## 验收证据

- 代码：`composer-controls.ts` 通过可选注入 `modelDirectories` 调用 vendor 的 per-session 模型选择服务；「深想」选该模型的 `high` 档、「快答」选 `low` 档，与 turn intent 同一次点击发出；服务缺失或选择失败时保留原档并弹出提示（不静默）。
- 单测：`tests/client/companion-and-provenance.spec.ts` 经真实 `registerComposerControls` 注入假目录，断言「深想 → `{reasoningEffort:'high'}`」「快答 → `low`」。
- 实机：`pnpm walk` `depth-toggle-agrees-with-native` 绿——点深想后原生胶囊 `DeepSeek-V4.1-Flash 1017 High`，点快答回 `Low`。
- 上游限制（登记 triggers）：`ctx.locale.register` 对已注册 namespace 直接 `throw`，本仓无法覆盖 `placeholder.hero`（「描述你想要构建的内容」）与权限胶囊（「工作区内修改 / Custom」）；权限胶囊是审批入口，本仓不隐身。

> 2026-12-03 补记（归档后实机复核）：会话尚未激活时（页面刚打开、还没有任何一轮），宿主 `selectModel` 会因「session is already owned by an active write handle」拒绝切换原生档位。此时客户端不再硬留「深想」高亮，而是让开关回落到原生档位并提示「本轮已跟随右侧显示」——两处信号仍然一致；会话激活后点击即真正同步。
