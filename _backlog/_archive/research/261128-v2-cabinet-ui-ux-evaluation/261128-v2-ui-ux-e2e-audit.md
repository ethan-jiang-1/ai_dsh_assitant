---
topic: V2 桌面幕僚团 UI/UX 预期与实机对照
intent: 以交互原型为基准在真实 V2 Web 实例上端到端实测并识别关键功能与体验落差
---

# V2 桌面幕僚团 UI/UX 端到端实机对照评审

> 基准原型：[v2-cabinet-ux-prototype.html](v2-cabinet-ux-prototype.html)（浏览器双击即用，涵盖 7 条「跑来跑去」V2 核心路径）
> 实机环境：独立 `dev` Web 实例（`pnpm start --fresh`，空 `cabinet/` 真 Day-0 冷启动 + Headless Chrome 1500×960 CDP 全流程取证）
> 实机截图目录：`runtime/tmp/v2-ux-audit/`（`proto-*.png`、`live-*.png`、`clean-*.png`）

## 一、大面总评：能否满足我们原来的预算思考？

**结论：✅ 大面框架与工程预算思考完全成立，但实机逐屏核对暴露了 2 个真功能断链（P0）与 5 个高杠杆体验落差（P1/P2）。**

1. **原预算思考已被实机证明可行**：
   - 整套 V2 客户端代码严格控制在 **953 行**（`< 1,000` 行硬红线内），完整复用 DSH 原生三栏（左 `ui-sidebar` / 中主舞台 / 右折叠栏 `ui-sidebar-right`），零自造大壳、零维护税；
   - 全流程真机走查（Day-0 启动 → 幕僚面板 4 Tab → 克隆/编辑表单 → 真 LLM 首轮对话 → P1-2 右栏移交 → 原文加载 → 深色模式切换）浏览器 **`consoleProblems = 0`、`exceptions = 0`**；
   - 原生左栏的彩色席位徽章（`首` / `财`）、深色模式语义令牌（`--dsha-*`）、窄右栏双 Tab 溯源阅读器视觉上与 DSH 原生风格高度融洽。
2. **为什么「跑一遍原型对照实机」极其值回票价**：
   - 单元测试与 `pnpm check` 全绿，但把预期交互原型与真实渲染像素逐屏对照后，立刻抓出了 **2 个真实运行态才暴露的断链**（右栏同目录引用的行号高亮丢失、机械复核算术表未灌入）以及 **中文高管界面混入英文/代码术语、提示条跨 Tab 粘滞、Day-0 空态无引导** 等直观体验问题。
   - **修复成本极低**：这 7 项里哪怕全部补齐，预计净增代码也不超过 ~40 行，仍在 `<1,000` 行预算内，无需动摇任何架构拍板。

## 二、7 条核心路径：原型预期 vs 实机像素对照

| # | 原型剧本 | 原型预期体验 | 实机运行实测结果（截图取证） | 判定 |
|---|---|---|---|---|
| ① | **Day-0 开箱与空白会话可见性** | 首次进入提示 4 席已就绪，点击任一席位发首句后立即常驻左栏 | `live-01` 显示：因 DSH 原生隐藏 0 轮空白会话，首次关闭「预览版说明」后左栏仅见 `新会话`，主区停在通用空白输入框，需用户自行发现左栏「幕僚与档案」。发完首句后 `live-08` 正常显出 `首 首席幕僚`、`财 财务与数据官` | ⚠️ **基本通，首屏发现性弱（P1-1）** |
| ② | **跨席调研 + Lite-IFC + 同步硬拒** | 跨密级外发弹原生单次审批卡；外联档越权读凭据/符号链接同步三段式红框硬拒 | 后端与测试已验证拦截逻辑；UI 端审计流水 Tab（`clean-10`）界面清晰，但空态时仅一行灰字，且 routine 席位变更不入审计表（仅 Lite-IFC 入账） | ✅ **核心通，空态可补说明** |
| ③ | **财务核算防死锁 + 右栏原文溯源** | P1-2 两步移交展开窄右栏双 Tab；顶部展示绿色机械复核表；点引用行号高亮 `L2-L4` | `live-08` 中 P1-2 移交、双 Tab 切换、事实/假设/建议分节全部流畅；但 `live-09` 暴露 **两处真断链**：同目录相对引用 `q4-revenue.csv:L2-L4` **未高亮行号（`hlCount = 0`）**，且 **绿色机械复核表未灌入** | ❌ **2 处 P0 断链（P0-1 / P0-2）** |
| ④ | **日程静默不插话 + 记忆冲突二选一** | 秘书蓝点/时钟不打断当前对话；`conflicts.json` 冻结冲突提供清晰对照二选一 | `clean-06` 证实 `shared/conflicts.json` 正确触发 `档案与冲突 (1)` 计数并展示「保留原结论 / 采纳新观察」按钮；但样式较平淡，且直接露出 `[untrusted]` 英文标签 | ⚠️ **功能通，视觉与文案偏糙（P1-2）** |
| ⑤ | **安全克隆新增第 5 席** | 克隆表单直观展示「继承项」vs「强制剥离项」清单；编辑表单全中文语义标签 | `clean-04` 克隆表单能正常提交，但只用一行小标题说明剥离，无清单预览；`clean-05` 编辑表单直接裸露 `canDispatch`、`confidential`、`read` 等代码字段名，且 `canConsult` 输入框过窄截断 | ⚠️ **功能通，偏工程表单（P1-2 / P2-1）** |
| ⑥ | **更换干净工作台 + 6 步搬家** | 校验 `~/.ssh` 硬拒、代码仓警告，报错中文易懂且切换 Tab 不残留 | `live-03` 校验 `~/.ssh` 时返回英文 `Desk directory path must be a non-empty absolute path.`（未展开 `~`），且该黄色警告条在切到 `档案与冲突`（`live-06`）和 `交付物`（`live-07`）后仍死死粘在顶部；多次搬家/重建还会残留重名 `高管幕僚台` 工作区 | ⚠️ **功能通，细节摩擦明显（P1-2 / P1-3 / P2-2）** |
| ⑦ | **200 行红线 + 深色模式 + 窄/宽切换** | 记忆编辑器实时显示 `N / 200 行`；深色语义令牌自然；右栏支持窄/全屏 | `live-11` 深色模式效果极佳（对比度、卡片层次、青色强调色均贴合原生）；但 `clean-06` 记忆编辑器无实时行数指示，且右栏阅读器顶部存在多余的 `关闭` 按钮（与原生 Tab `×` 重复） | ✅ **暗色惊艳，2 处小打磨（P2-1 / P2-2）** |

## 三、落差明细与精确代码定位

### 🔴 P0：必须补齐的功能/交互断链

1. **P0-1 · 交付包内同目录引用丢失原文行号高亮（`hlCount = 0`）**
   - **现象**：交付包 `brief.md` 写 `[q4-revenue.csv:L2-L4]`，实机 `live-09` 成功加载了 `q4-revenue.csv` 的 L1–L7，但 L2–L4 没有任何高亮。
   - **根因**：[`cabinet-routes.ts`](../../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L367-L379) 的 `handleSource()` 在 `readCitedSource(host.deskDir, target)` 失败后，直接把 `:L2-L4` 正则剥离再调用 `readDeliverableFile(host.deskDir, dir, bare)`，导致 `highlightLines` 被丢弃。
   - **修复思路**：在 fallback 前先调 `readCitedSource(host.deskDir, `${dir}/${target}`)`（~3 行代码），即可复用 [`reader.ts`](../../../../packages/cabinet-core/src/verify/reader.ts#L184-L206) 已写好的行号区间解析。

2. **P0-2 · 右栏「机械复核结果」算术核验表在实机空转**
   - **现象**：[`SourceLinkedReader`](../../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts#L47-L51) 已写好精美的绿色机械复核表 UI，但 `live-09` 中完全没有显示，仅显示了脚本和原文。
   - **根因**：[`reader-model.ts`](../../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts#L62-L69) 依赖 `target.arithmetic`，但 [`cabinet-routes.ts`](../../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L354-L365) 的 `handleDeliverable()` 与 [`reader-tab.ts`](../../../../packages/dsh-smart-assistant/src/client/reader-tab.ts#L56-L60) 从未读取并透传交付包中的 `verify.json` / 算术核验数据。
   - **修复思路**：在 `handleDeliverable()` 中检测并安全读取同目录 `verify.json`（或算术检查结果），在 `reader-tab.ts` 灌入 `verificationRows`。

### 🟡 P1：高 ROI 体验打磨（最影响高管第一印象）

3. **P1-1 · Day-0 开箱首屏发现性弱**
   - **现象**：首次启动（`live-01`）因为 DSH 原生隐藏 0 轮会话，左栏工作区下看不到任何幕僚，主区停在空白通用对话框。
   - **建议**：不违背「不造假消息」红线的前提下，① 在席位卡上对未对话过的席位标明「待启封」提示并将按钮文案改为「发起首轮对话」；② 考虑在首次冷启动且 0 席有对话时，默认激活或轻量引导至 `幕僚与档案` 面板。

4. **P1-2 · 中文界面混入英文/代码标识符与英文校验错**
   - **现象**：席位卡底栏 `confidential · 0 dirs · 0 sched`（`clean-02`）；编辑表单 `canDispatch` / `canConsult (id1, id2)` / `internal` / `read`（`clean-05`）；冲突卡 `[untrusted]`（`clean-06`）；工作台校验输入 `~/.ssh` 报英文 `Desk directory path must be a non-empty absolute path.`（`live-03`）。
   - **建议**：统一收口为自然中文高管用语（`机密级 · 授权 0 目录 · 0 项日程`、`允许跨席调度`、`外部不可信来源`）；工作台路径校验在后端支持 `~` 展开并返回友好中英文错误。

5. **P1-3 · 顶部 `notice` 警告横幅跨 Tab 粘滞且不可关闭**
   - **现象**：在 `席位与工作台` 触发路径报错后，切到 `档案与冲突` 和 `交付物` 仍挂在顶部（`live-06`、`live-07`）。
   - **建议**：切换 Tab 时清空 `notice`，并给横幅增加可点击关闭的 `×` 按钮。

### 🟢 P2：顺手提升的精致度

6. **P2-1 · 安全克隆缺少「继承 vs 剥离」清单预览；`MEMORY.md` 编辑器缺 `N / 200 行` 实时计数**
   - 克隆表单增加 2 行清晰说明（继承人格与档位 / 剥离私有记忆、授权目录、会话与日程）；记忆编辑器头部随输入实时显示 `当前行数 / 200 行`。

7. **P2-2 · 右栏双关闭按钮冗余 + 交付物打开未匹配撰写席位 + 工作区重名遗留**
   - 移除 `SourceLinkedReader` 顶部重复的 `关闭` 按钮（直接复用 DSH 原生右栏 Tab 的 `×`）；
   - `roster-bridge.ts` 调用 `workspaceRegistry.create(host.deskDir, '高管幕僚台')` 前先核查是否已存在同路径或旧幕僚台工作区，避免多次搬家/重建后左栏并排出现两个 `高管幕僚台`（`clean-02` 左栏实拍可见）。

## 四、下一步决策建议

大面架构与 `<1,000` 行极薄 UI 预算**完全过关、无需返工**。建议按用户意愿择机开一张极小收口卡（单次 vertical slice，预计改动 `< 80` 行、不超 1,000 行客户端红线）：
- **必做**：修完 **P0-1**（行号高亮）+ **P0-2**（机械复核表灌入）；
- **强烈建议同批带走**：**P1-2**（去代码黑话）+ **P1-3**（提示条清零与关闭）+ **P2-1/P2-2**（实时行数、去冗余关闭按钮、去重名工作区）。

## 五、P0 / P1 修复与实机复核记录（2026-11-28）

全部 2 项 P0 与 3 项 P1 已在本仓一次性修复并完成真机 CDP 逐屏复核（客户端源码总计 **996 行**，仍严格 `< 1,000` 行；P2 项按约定延后）：

- **P0-1（已修并实机复核）**：[`cabinet-routes.ts`](../../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts) `handleSource()` 对交付包同目录相对引用先走 `readCitedSource(host.deskDir, '<dir>/<target>')` 保留 `:L<start>-L<end>` 行号区间；实机截图 `runtime/tmp/v2-ux-audit/after-05-reader-evidence-fixed.png` 证实 `L2–L4` 青色高亮生效（`hlCount = 3`）。
- **P0-2（已修并实机复核）**：`handleDeliverable()` 安全解析同目录 `verify.json` / `verification.json` 并透传至 `reader-tab.ts` → `reader-model.ts` → `SourceLinkedReader`；实机 `after-05-reader-evidence-fixed.png` 完整呈现绿色「机械复核结果」算术核验表。
- **P1-1（已修并实机复核）**：`/api/cabinet.state` 复用 DSH 原生 `sessionController.list({}, signal)` 返回 `seatBlankById`；当全部启用席位为 0 轮空白且未打开其他面板时，客户端启动自动切至 `幕僚与档案` 并显示首次使用提示、`待启封` 标签与「发起首轮对话」按钮（`after-01-day0-auto-cabinet.png`）。
- **P1-2（已修并实机复核）**：`validateDeskDir` 与 `parseAuthorizedDirs` 支持 `~/` 展开（`~/.ssh` 精准命中 `forbidden_root` 而非相对路径误报），中英文校验文案与席位卡/编辑表单/冲突卡全面去代码黑话（`after-02-edit-form-zh.png`、`after-03-desk-ssh-zh.png`、`after-04-brain-clean-notice.png`）。
- **P1-3（已修并实机复核）**：顶部提示横幅增加 `×` 关闭按钮且切换子 Tab 自动清空（`after-03` → `after-04` 实拍验证）。
- **门禁回归**：`pnpm check` 全绿（4 份 `tsconfig` 0 错误、14 测试文件 53 项通过、17/17 门禁通过、浏览器 `consoleProblems = 0`、`exceptions = 0`）。

